from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Form, Response, UploadFile
from pydantic import Field, StringConstraints
from sqlalchemy import and_, func, select
from sqlalchemy.orm import Session

from attendance_api.db import get_db
from attendance_api.errors import ApiError
from attendance_api.models import ClassGroup, Course, Enrollment, Student, User
from attendance_api.models.quick import QuickSession
from attendance_api.models.training_reports import ReportPage, ReportSubmission, ReportTask
from attendance_api.modules.auth.dependencies import require_password_changed, require_teacher
from attendance_api.modules.auth.quick import check_session
from attendance_api.modules.courses.service import get_owned_class_group
from attendance_api.modules.portal.router import no_cache, require_student
from attendance_api.modules.portal.service import get_enrolled_class
from attendance_api.modules.training_reports.images import prepared_images
from attendance_api.modules.training_reports.submissions import (
    PageView,
    SubmissionView,
    current_submission,
    parse_manifest,
    replace_submission,
    submission_view,
)
from attendance_api.schemas.common import ApiModel

router = APIRouter(
    prefix="/api/v1",
    tags=["training-reports"],
    dependencies=[Depends(require_password_changed), Depends(no_cache)],
)
DB = Annotated[Session, Depends(get_db)]
Teacher = Annotated[User, Depends(require_teacher)]
Learner = Annotated[User | QuickSession, Depends(require_student)]
CLASS = "/classes/{class_id}/reports"
MY = "/student" + CLASS
PRESET = (
    ("practice_1", "实训一"),
    ("practice_2", "实训二"),
    ("practice_3", "实训三"),
    ("final", "期末综合实训报告"),
)


class NewTask(ApiModel):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]


class Publish(ApiModel):
    task_ids: list[str] = Field(min_length=1)


class TaskView(ApiModel):
    id: str
    title: str
    status: str
    version: int = 0
    page_count: int = 0
    submitted_at: datetime | None = None


class TaskList(ApiModel):
    items: list[TaskView]
    course_name: str
    class_name: str
    writable: bool


class RosterRow(ApiModel):
    enrollment_id: str
    student_number: str
    name: str
    submitted_at: datetime | None
    page_count: int = 0
    pages: list[PageView] = Field(default_factory=list)


class Roster(ApiModel):
    items: list[RosterRow]
    total: int
    submitted: int
    missing: int


def not_found() -> ApiError:
    return ApiError(404, "RESOURCE_NOT_FOUND", "报告不存在或无权查看")


def active(group: ClassGroup, course: Course) -> bool:
    return group.status == "ACTIVE" and course.status == "ACTIVE"


def lock_active_class(
    db: Session, class_id: str, course_id: str, *, exclusive: bool = False
) -> None:
    # Always lock course, class, then task, including the close-versus-submit path.
    course = db.get(Course, course_id, with_for_update={"read": True}, populate_existing=True)
    group = db.get(
        ClassGroup, class_id, with_for_update={"read": not exclusive}, populate_existing=True
    )
    if not group or not course or not active(group, course):
        raise ApiError(409, "RESOURCE_STATE_CONFLICT", "课程或班级已归档，无法修改报告")


def teacher_write_scope(db: Session, teacher: User, class_id: str) -> None:
    group, course = get_owned_class_group(db, teacher_id=teacher.id, class_group_id=class_id)
    lock_active_class(db, group.id, course.id, exclusive=True)


def find_task(
    db: Session, class_id: str, task_id: str, *, student: bool = False, lock: bool = False
) -> ReportTask:
    statement = select(ReportTask).where(ReportTask.class_id == class_id, ReportTask.id == task_id)
    if student:
        statement = statement.where(ReportTask.status != "DRAFT")
    if lock:
        statement = statement.with_for_update().execution_options(populate_existing=True)
    task = db.scalar(statement)
    if task is None:
        raise not_found()
    return task


@router.get(CLASS)
def list_tasks(class_id: str, db: DB, teacher: Teacher) -> TaskList:
    group, course = get_owned_class_group(db, teacher_id=teacher.id, class_group_id=class_id)
    tasks = db.scalars(
        select(ReportTask)
        .where(ReportTask.class_id == group.id)
        .order_by(ReportTask.created_at, ReportTask.id)
    )
    return TaskList(
        course_name=course.name,
        class_name=group.name,
        writable=active(group, course),
        items=[TaskView.model_validate(t) for t in tasks],
    )


@router.get(MY)
def my_tasks(class_id: str, db: DB, user: Learner) -> TaskList:
    enrollment, group, course = get_enrolled_class(db, user=user, class_id=class_id)
    page_count = (
        select(func.count(ReportPage.id))
        .where(ReportPage.submission_id == ReportSubmission.id)
        .correlate(ReportSubmission)
        .scalar_subquery()
    )
    rows = db.execute(
        select(ReportTask, ReportSubmission.version, ReportSubmission.submitted_at, page_count)
        .outerjoin(
            ReportSubmission,
            and_(
                ReportSubmission.task_id == ReportTask.id,
                ReportSubmission.enrollment_id == enrollment.id,
            ),
        )
        .where(ReportTask.class_id == class_id, ReportTask.status != "DRAFT")
        .order_by(ReportTask.created_at, ReportTask.id)
    )
    items = [
        TaskView(
            id=t.id,
            title=t.title,
            status=t.status,
            version=version or 0,
            submitted_at=at.replace(tzinfo=UTC) if at else None,
            page_count=count,
        )
        for t, version, at, count in rows
    ]
    return TaskList(
        items=items, class_name=group.name, course_name=course.name, writable=active(group, course)
    )


@router.post(CLASS, status_code=201)
def create_task(class_id: str, payload: NewTask, db: DB, teacher: Teacher) -> TaskView:
    teacher_write_scope(db, teacher, class_id)
    task = ReportTask(class_id=class_id, title=payload.title)
    db.add(task)
    db.commit()
    return TaskView.model_validate(task)


@router.post(CLASS + "/preset")
def create_preset(class_id: str, db: DB, teacher: Teacher) -> list[TaskView]:
    teacher_write_scope(db, teacher, class_id)
    tasks = {
        t.preset_key: t
        for t in db.scalars(
            select(ReportTask)
            .where(ReportTask.class_id == class_id, ReportTask.preset_key.is_not(None))
            .with_for_update()
        )
    }
    for key, title in PRESET:
        if key not in tasks:
            tasks[key] = ReportTask(class_id=class_id, preset_key=key, title=title)
            db.add(tasks[key])
    db.commit()
    return [TaskView.model_validate(tasks[key]) for key, _ in PRESET]


@router.post(CLASS + "/publish")
def publish(class_id: str, payload: Publish, db: DB, teacher: Teacher) -> list[TaskView]:
    teacher_write_scope(db, teacher, class_id)
    ids = set(payload.task_ids)
    tasks = list(
        db.scalars(
            select(ReportTask)
            .where(ReportTask.class_id == class_id, ReportTask.id.in_(ids))
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    )
    if len(tasks) != len(ids):
        raise not_found()
    if any(t.status == "CLOSED" for t in tasks):
        raise ApiError(409, "RESOURCE_STATE_CONFLICT", "已结束的任务无法再次发布")
    for t in tasks:
        t.status = "OPEN"
    db.commit()
    return [TaskView.model_validate(t) for t in tasks]


@router.post(CLASS + "/{task_id}/close")
def close(class_id: str, task_id: str, db: DB, teacher: Teacher) -> TaskView:
    teacher_write_scope(db, teacher, class_id)
    task = find_task(db, class_id, task_id, lock=True)
    if task.status == "DRAFT":
        raise ApiError(409, "RESOURCE_STATE_CONFLICT", "任务尚未发布")
    task.status = "CLOSED"
    db.commit()
    return TaskView.model_validate(task)


@router.get(MY + "/{task_id}/submission")
def my_submission(class_id: str, task_id: str, db: DB, user: Learner) -> SubmissionView:
    enrollment, _, _ = get_enrolled_class(db, user=user, class_id=class_id)
    find_task(db, class_id, task_id, student=True)
    return submission_view(db, current_submission(db, task_id, enrollment.id))


@router.put(MY + "/{task_id}/submission")
def submit(
    class_id: str,
    task_id: str,
    db: DB,
    user: Learner,
    manifest: Annotated[str, Form()],
    files: list[UploadFile] | None = None,
) -> SubmissionView:
    enrollment, group, course = get_enrolled_class(db, user=user, class_id=class_id)
    task = find_task(db, class_id, task_id, student=True)
    if task.status != "OPEN":
        raise ApiError(409, "RESOURCE_STATE_CONFLICT", "教师已结束收取")
    if not active(group, course):
        raise ApiError(409, "RESOURCE_STATE_CONFLICT", "课程或班级已归档，无法修改报告")
    enrollment_id, course_id, student_id = enrollment.id, course.id, user.student_id
    uploads = files or []
    payload = parse_manifest(manifest, len(uploads))
    quick_hash = user.token_hash if isinstance(user, QuickSession) else None
    if quick_hash and payload.version != 0:
        raise ApiError(403, "PASSWORD_REQUIRED", "更新已交报告请使用密码登录")
    # Release the read transaction while decoding photos. Revalidate in the write transaction.
    db.rollback()
    with prepared_images(uploads) as paths:
        lock_active_class(db, class_id, course_id)
        task = find_task(db, class_id, task_id, student=True, lock=True)
        if task.status != "OPEN":
            raise ApiError(409, "RESOURCE_STATE_CONFLICT", "教师已结束收取")
        current = db.get(
            Enrollment, enrollment_id, with_for_update={"read": True}, populate_existing=True
        )
        if (
            current is None
            or current.student_id != student_id
            or current.class_group_id != class_id
            or current.status != "ACTIVE"
        ):
            raise not_found()
        if quick_hash:
            check_session(db, quick_hash, lock=True)
        return replace_submission(db, task_id, current.id, payload, paths)


@router.get(CLASS + "/{task_id}/roster")
def roster(class_id: str, task_id: str, db: DB, teacher: Teacher) -> Roster:
    get_owned_class_group(db, teacher_id=teacher.id, class_group_id=class_id)
    find_task(db, class_id, task_id)
    rows = db.execute(
        select(
            Enrollment.id.label("enrollment_id"),
            Student.student_number,
            Student.name,
            ReportSubmission.submitted_at,
            ReportPage.id.label("page_id"),
            ReportPage.position,
        )
        .select_from(Enrollment)
        .join(Student, Student.id == Enrollment.student_id)
        .outerjoin(
            ReportSubmission,
            and_(
                ReportSubmission.enrollment_id == Enrollment.id, ReportSubmission.task_id == task_id
            ),
        )
        .outerjoin(ReportPage, ReportPage.submission_id == ReportSubmission.id)
        .where(Enrollment.class_group_id == class_id, Enrollment.status == "ACTIVE")
        .order_by(Student.student_number, ReportPage.position)
    )
    students: dict[str, RosterRow] = {}
    for row in rows:
        if row.enrollment_id not in students:
            students[row.enrollment_id] = RosterRow(
                enrollment_id=row.enrollment_id,
                student_number=row.student_number,
                name=row.name,
                submitted_at=row.submitted_at.replace(tzinfo=UTC) if row.submitted_at else None,
            )
        if row.page_id:
            student = students[row.enrollment_id]
            student.pages.append(PageView(id=row.page_id, position=row.position))
            student.page_count += 1
    items = list(students.values())
    submitted = sum(s.page_count > 0 for s in items)
    return Roster(
        items=items, total=len(items), submitted=submitted, missing=len(items) - submitted
    )


def image_response(
    db: Session, class_id: str, task_id: str, page_id: str, enrollment_id: str | None = None
) -> Response:
    statement = (
        select(ReportPage.jpeg)
        .join(ReportSubmission, ReportSubmission.id == ReportPage.submission_id)
        .join(Enrollment, Enrollment.id == ReportSubmission.enrollment_id)
        .where(
            ReportPage.id == page_id,
            ReportSubmission.task_id == task_id,
            Enrollment.class_group_id == class_id,
            Enrollment.status == "ACTIVE",
        )
    )
    if enrollment_id:
        statement = statement.where(Enrollment.id == enrollment_id)
    jpeg = db.scalar(statement)
    if jpeg is None:
        raise not_found()
    return Response(jpeg, media_type="image/jpeg", headers={"Cache-Control": "no-store"})


@router.get(CLASS + "/{task_id}/pages/{page_id}")
def teacher_page(class_id: str, task_id: str, page_id: str, db: DB, teacher: Teacher) -> Response:
    get_owned_class_group(db, teacher_id=teacher.id, class_group_id=class_id)
    find_task(db, class_id, task_id)
    return image_response(db, class_id, task_id, page_id)


@router.get(MY + "/{task_id}/pages/{page_id}")
def my_page(class_id: str, task_id: str, page_id: str, db: DB, user: Learner) -> Response:
    enrollment, _, _ = get_enrolled_class(db, user=user, class_id=class_id)
    find_task(db, class_id, task_id, student=True)
    return image_response(db, class_id, task_id, page_id, enrollment.id)
