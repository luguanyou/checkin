import re
import unicodedata
from collections.abc import Iterable
from tempfile import TemporaryFile
from typing import Annotated
from urllib.parse import quote
from zipfile import ZIP_STORED, ZipFile

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from starlette.background import BackgroundTask

from attendance_api.db import get_db
from attendance_api.errors import ApiError
from attendance_api.models import (
    Enrollment,
    ReportPage,
    ReportSubmission,
    ReportTask,
    Student,
    User,
)
from attendance_api.modules.auth.dependencies import require_password_changed, require_teacher
from attendance_api.modules.courses.service import get_owned_class_group

router = APIRouter(prefix="/api/v1", dependencies=[Depends(require_password_changed)])


def folder_name(value: str) -> str:
    value = unicodedata.normalize("NFC", value)
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", value).strip()[:100].rstrip(". ") or "_"
    if re.fullmatch(r"CON|PRN|AUX|NUL|(?:COM|LPT)[1-9¹²³]", name.split(".")[0], re.I):
        name = "_" + name
    return name


def directory_map(entries: Iterable[tuple[str, str]]) -> dict[str, str]:
    used: set[str] = set()
    names: dict[str, str] = {}
    for key, label in sorted(entries):
        base = folder_name(label)
        name = base
        suffix = 1
        while name.casefold() in used:
            suffix += 1
            name = f"{base} ({suffix})"
        names[key] = name
        used.add(name.casefold())
    return names


@router.get("/classes/{class_id}/reports/export.zip", tags=["training-reports"])
def export_reports(
    class_id: str,
    db: Annotated[Session, Depends(get_db)],
    teacher: Annotated[User, Depends(require_teacher)],
    task_id: str | None = None,
) -> StreamingResponse:
    group, course = get_owned_class_group(db, teacher_id=teacher.id, class_group_id=class_id)
    tasks = db.execute(
        select(ReportTask.id, ReportTask.title).where(ReportTask.class_id == class_id)
    )
    titles = directory_map((key, title) for key, title in tasks)
    if task_id is not None and task_id not in titles:
        raise ApiError(404, "RESOURCE_NOT_FOUND", "实训任务不存在")
    roster = db.execute(
        select(Enrollment.id, Student.student_number, Student.name)
        .join(Student, Student.id == Enrollment.student_id)
        .where(Enrollment.class_group_id == class_id, Enrollment.status == "ACTIVE")
    )
    students = directory_map((key, f"{number}_{name}") for key, number, name in roster)
    query = (
        select(
            ReportSubmission.enrollment_id,
            ReportTask.id,
            ReportPage.position,
            ReportPage.jpeg,
            func.count().over(partition_by=ReportPage.submission_id),
        )
        .select_from(ReportPage)
        .join(ReportSubmission, ReportSubmission.id == ReportPage.submission_id)
        .join(ReportTask, ReportTask.id == ReportSubmission.task_id)
        .join(Enrollment, Enrollment.id == ReportSubmission.enrollment_id)
        .where(
            ReportTask.class_id == class_id,
            Enrollment.class_group_id == class_id,
            Enrollment.status == "ACTIVE",
            ReportTask.status.in_(("OPEN", "CLOSED")),
        )
        .order_by(ReportSubmission.enrollment_id, ReportTask.id, ReportPage.position)
    )
    if task_id is not None:
        query = query.where(ReportTask.id == task_id)
    course_dir, class_dir = folder_name(course.name), folder_name(group.name)
    # Build the ZIP before sending headers so empty or failed exports have a normal API error.
    archive = TemporaryFile(mode="w+b")
    try:
        with ZipFile(archive, "w", compression=ZIP_STORED) as output:
            rows = db.execute(query.execution_options(yield_per=1))
            try:
                for member, task, position, jpeg, count in rows:
                    page = f"{position:0{max(2, len(str(count)))}d}.jpg"
                    path = "/".join((course_dir, class_dir, students[member], titles[task], page))
                    output.writestr(path, jpeg)
            finally:
                rows.close()
            if not output.filelist:
                raise ApiError(409, "NO_REPORTS", "暂无已交报告可下载")
        size = archive.tell()
        archive.seek(0)
        label = titles[task_id] if task_id is not None else "全班报告"
        filename = quote(f"{course_dir}_{class_dir}_{label}.zip", safe="")
        return StreamingResponse(
            iter(lambda: archive.read(256 * 1024), b""),
            media_type="application/zip",
            headers={
                "Cache-Control": "no-store",
                "Content-Length": str(size),
                "Content-Disposition": f"attachment; filename*=UTF-8''{filename}",
            },
            background=BackgroundTask(archive.close),
        )
    except BaseException:
        archive.close()
        raise
