from datetime import UTC, datetime, timedelta
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Form, Request, Response, UploadFile
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import Field, StringConstraints
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from attendance_api.db import get_db
from attendance_api.errors import ApiError
from attendance_api.models import QuickSession, QuickWindow, Student, User
from attendance_api.models.base import utc_now
from attendance_api.modules.auth.dependencies import (
    bearer_scheme,
    require_admin,
    require_password_changed,
)
from attendance_api.modules.auth.quick import check_session, disabled, limit_attempts, window_end
from attendance_api.modules.portal.router import audit, no_cache
from attendance_api.modules.portal.service import (
    get_enrolled_class,
    student_class_data,
    student_classes,
)
from attendance_api.modules.registrations.service import eligible_classes
from attendance_api.modules.teaching_content.router import (
    StudentContentList,
    student_attachment,
    student_content,
)
from attendance_api.modules.training_reports.router import TaskList, find_task, my_tasks, submit
from attendance_api.modules.training_reports.submissions import SubmissionView, current_submission
from attendance_api.schemas.common import ApiModel
from attendance_api.security.tokens import generate_refresh_token, hash_refresh_token

router = APIRouter(prefix="/api/v1/quick", tags=["auth"], dependencies=[Depends(no_cache)])
DB = Annotated[Session, Depends(get_db)]


class WindowInput(ApiModel):
    minutes: int = Field(ge=0, le=1440, strict=True)


class Credentials(ApiModel):
    student_number: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)
    ]
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]


def timestamp(end: datetime | None) -> str | None:
    return end.replace(tzinfo=UTC).isoformat() if end else None


@router.get("/window")
def status(db: DB) -> dict[str, str | None]:
    return {"ends_at": timestamp(window_end(db))}


@router.put("/window", dependencies=[Depends(require_password_changed)])
def configure(
    payload: WindowInput, db: DB, request: Request, admin: Annotated[User, Depends(require_admin)]
) -> dict[str, str | None]:
    window = db.get(QuickWindow, 1, with_for_update=True, populate_existing=True)
    if window is None:
        window = QuickWindow(id=1)
        db.add(window)
    before = timestamp(window.ends_at)
    # A later opening must never restore a previously issued token.
    db.execute(delete(QuickSession))
    window.ends_at = (
        (utc_now() + timedelta(minutes=payload.minutes)).replace(microsecond=0)
        if payload.minutes
        else None
    )
    result = {"ends_at": timestamp(window.ends_at)}
    audit(
        db, admin, request, "QUICK_WINDOW_CHANGED", "quick_window", "1", {"ends_at": before}, result
    )
    db.commit()
    return result


def current(
    db: DB, credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)]
) -> QuickSession:
    if not credentials or not credentials.credentials.startswith("quick_"):
        raise ApiError(401, "QUICK_EXPIRED", "请重新登录")
    return check_session(db, hash_refresh_token(credentials.credentials))


Learner = Annotated[QuickSession, Depends(current)]


def identity(student: Student, end: datetime) -> dict[str, str]:
    return {
        "id": f"quick:{student.id}",
        "username": student.student_number,
        "display_name": student.name,
        "quick_until": end.replace(tzinfo=UTC).isoformat(),
    }


@router.post("/login")
def login(payload: Credentials, request: Request, db: DB) -> dict[str, Any]:
    ip = request.client.host[:45] if request.client else "unknown"
    limit_attempts(ip, payload.student_number)
    end = window_end(db, lock=True)
    if not end:
        raise ApiError(403, "QUICK_CLOSED", "学号快捷登录未开放，请使用密码登录")
    student = db.scalar(
        select(Student).where(func.lower(Student.student_number) == payload.student_number.lower())
    )
    if (
        not student
        or student.name != payload.name
        or student.student_number.lower() != payload.student_number.lower()
        or disabled(db, student.id)
        or not eligible_classes(db, student.id)
    ):
        limit_attempts(ip, payload.student_number, failed=True)
        raise ApiError(401, "QUICK_DENIED", "姓名或学号不匹配，或当前无法快捷登录")
    token = "quick_" + generate_refresh_token()
    db.add(
        QuickSession(
            token_hash=hash_refresh_token(token),
            student_id=student.id,
            issued_at=utc_now(),
            ip_address=ip,
        )
    )
    result = {"access_token": token, "user": identity(student, end)}
    db.commit()
    return result


@router.get("/me")
def me(db: DB, user: Learner) -> dict[str, str]:
    student = db.get(Student, user.student_id)
    end = window_end(db)
    if not student or not end:
        raise ApiError(401, "QUICK_EXPIRED", "请重新登录")
    return identity(student, end)


@router.post("/logout", status_code=204)
def logout(db: DB, user: Learner) -> None:
    db.delete(user)
    db.commit()


@router.get("/student/classes")
def classes(db: DB, user: Learner) -> dict[str, Any]:
    return {"items": student_classes(db, user)}


CLASS = "/student/classes/{class_id}"


@router.get(CLASS)
def attendance(class_id: str, db: DB, user: Learner) -> dict[str, Any]:
    return student_class_data(db, user=user, class_id=class_id)


@router.get(CLASS + "/teaching-content")
def materials(class_id: str, db: DB, user: Learner) -> StudentContentList:
    return student_content(class_id, db, user)


@router.get(CLASS + "/teaching-content/{item_id}/attachment")
def attachment(class_id: str, item_id: str, attachment_id: str, db: DB, user: Learner) -> Response:
    return student_attachment(class_id, item_id, db, user, attachment_id)


@router.get(CLASS + "/reports")
def tasks(class_id: str, db: DB, user: Learner) -> TaskList:
    return my_tasks(class_id, db, user)


@router.get(CLASS + "/reports/{task_id}/submission")
def first_submission(class_id: str, task_id: str, db: DB, user: Learner) -> SubmissionView:
    enrollment, _, _ = get_enrolled_class(db, user=user, class_id=class_id)
    find_task(db, class_id, task_id, student=True)
    if current_submission(db, task_id, enrollment.id):
        raise ApiError(403, "PASSWORD_REQUIRED", "已提交，查看或更新报告请使用密码登录")
    return SubmissionView(version=0, submitted_at=None, pages=[])


@router.put(CLASS + "/reports/{task_id}/submission")
def upload(
    class_id: str,
    task_id: str,
    db: DB,
    user: Learner,
    manifest: Annotated[str, Form()],
    files: list[UploadFile] | None = None,
) -> SubmissionView:
    result = submit(class_id, task_id, db, user, manifest, files)
    # This entry grants no access to the photos after submission.
    return result.model_copy(update={"pages": []})
