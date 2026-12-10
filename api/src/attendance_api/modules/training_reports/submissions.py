from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated

from pydantic import Field, StrictInt, ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from attendance_api.config import get_settings
from attendance_api.errors import ApiError
from attendance_api.models.base import utc_now
from attendance_api.models.training_reports import ReportPage, ReportSubmission
from attendance_api.schemas.common import ApiModel


class KeptPage(ApiModel):
    page_id: str = Field(min_length=1, max_length=36)


class UploadedPage(ApiModel):
    file_index: Annotated[StrictInt, Field(ge=0)]


class Manifest(ApiModel):
    version: Annotated[StrictInt, Field(ge=0)]
    pages: list[KeptPage | UploadedPage] = Field(min_length=1)


class PageView(ApiModel):
    id: str
    position: int


class SubmissionView(ApiModel):
    version: int
    submitted_at: datetime | None
    pages: list[PageView]


def parse_manifest(raw: str, file_count: int) -> Manifest:
    try:
        manifest = Manifest.model_validate_json(raw)
    except ValidationError as exc:
        raise ApiError(400, "INVALID_REQUEST", "请至少选择一页，并确认页序") from exc
    if len(manifest.pages) > get_settings().report_max_pages:
        raise ApiError(413, "UPLOAD_TOO_LARGE", "报告页数超过限制")
    indexes = [p.file_index for p in manifest.pages if isinstance(p, UploadedPage)]
    kept = [p.page_id for p in manifest.pages if isinstance(p, KeptPage)]
    if sorted(indexes) != list(range(file_count)) or len(kept) != len(set(kept)):
        raise ApiError(400, "INVALID_REQUEST", "页序与上传文件不匹配")
    return manifest


def current_submission(
    db: Session, task_id: str, enrollment_id: str, *, lock: bool = False
) -> ReportSubmission | None:
    statement = select(ReportSubmission).where(
        ReportSubmission.task_id == task_id, ReportSubmission.enrollment_id == enrollment_id
    )
    if lock:
        statement = statement.with_for_update().execution_options(populate_existing=True)
    return db.scalar(statement)


def submission_view(db: Session, submission: ReportSubmission | None) -> SubmissionView:
    if submission is None:
        return SubmissionView(version=0, submitted_at=None, pages=[])
    pages = db.execute(
        select(ReportPage.id, ReportPage.position)
        .where(ReportPage.submission_id == submission.id)
        .order_by(ReportPage.position)
    )
    return SubmissionView(
        version=submission.version,
        submitted_at=submission.submitted_at.replace(tzinfo=UTC),
        pages=[PageView(id=p.id, position=p.position) for p in pages],
    )


def replace_submission(
    db: Session, task_id: str, enrollment_id: str, manifest: Manifest, paths: list[Path]
) -> SubmissionView:
    submission = current_submission(db, task_id, enrollment_id, lock=True)
    if manifest.version != (submission.version if submission else 0):
        raise ApiError(409, "REPORT_CHANGED", "报告已在其他页面更新，请刷新后重试")
    existing: dict[str, ReportPage] = {}
    if submission is not None:
        existing = {
            page.id: page
            for page in db.scalars(
                select(ReportPage)
                .where(ReportPage.submission_id == submission.id)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
        }
    kept = {p.page_id for p in manifest.pages if isinstance(p, KeptPage)}
    if not kept.issubset(existing):
        raise ApiError(400, "INVALID_REQUEST", "报告页不存在或已被替换")
    if submission is None:
        submission = ReportSubmission(task_id=task_id, enrollment_id=enrollment_id, version=0)
        db.add(submission)
        db.flush()
    for page in existing.values():
        if page.id in kept:
            page.position += len(existing) + len(manifest.pages)
        else:
            db.delete(page)
    db.flush()
    result_pages = []
    for position, entry in enumerate(manifest.pages, start=1):
        if isinstance(entry, KeptPage):
            page = existing[entry.page_id]
            page.position = position
        else:
            page = ReportPage(
                submission_id=submission.id,
                position=position,
                jpeg=paths[entry.file_index].read_bytes(),
            )
            db.add(page)
        db.flush()
        result_pages.append(PageView(id=page.id, position=position))
    submission.version += 1
    submission.submitted_at = utc_now()
    result = SubmissionView(
        version=submission.version,
        submitted_at=submission.submitted_at.replace(tzinfo=UTC),
        pages=result_pages,
    )
    db.commit()
    return result
