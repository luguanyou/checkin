from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, LargeBinary, String, UniqueConstraint
from sqlalchemy.dialects.mysql import DATETIME, MEDIUMBLOB
from sqlalchemy.orm import Mapped, mapped_column

from attendance_api.models.base import MYSQL_TABLE_OPTIONS, Base, UUIDPrimaryKeyMixin, utc_now


class ReportTask(UUIDPrimaryKeyMixin, Base):
    __tablename__ = "report_tasks"
    __table_args__ = (
        UniqueConstraint("class_id", "preset_key", name="uq_report_tasks_class_preset"),
        CheckConstraint("status IN ('DRAFT','OPEN','CLOSED')", name="status"),
        MYSQL_TABLE_OPTIONS,
    )

    class_id: Mapped[str] = mapped_column(ForeignKey("class_groups.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(String(120))
    preset_key: Mapped[str | None] = mapped_column(String(24))
    status: Mapped[str] = mapped_column(String(16), default="DRAFT")
    created_at: Mapped[datetime] = mapped_column(
        DateTime().with_variant(DATETIME(fsp=6), "mysql"), default=utc_now
    )


class ReportSubmission(UUIDPrimaryKeyMixin, Base):
    __tablename__ = "report_submissions"
    __table_args__ = (
        UniqueConstraint("task_id", "enrollment_id", name="uq_report_submissions_task_enrollment"),
        MYSQL_TABLE_OPTIONS,
    )

    task_id: Mapped[str] = mapped_column(ForeignKey("report_tasks.id", ondelete="CASCADE"))
    enrollment_id: Mapped[str] = mapped_column(ForeignKey("enrollments.id", ondelete="CASCADE"))
    version: Mapped[int] = mapped_column(default=1)
    submitted_at: Mapped[datetime] = mapped_column(
        DateTime().with_variant(DATETIME(fsp=6), "mysql"), default=utc_now
    )


class ReportPage(UUIDPrimaryKeyMixin, Base):
    __tablename__ = "report_pages"
    __table_args__ = (
        UniqueConstraint("submission_id", "position", name="uq_report_pages_submission_position"),
        MYSQL_TABLE_OPTIONS,
    )

    submission_id: Mapped[str] = mapped_column(
        ForeignKey("report_submissions.id", ondelete="CASCADE")
    )
    position: Mapped[int]
    jpeg: Mapped[bytes] = mapped_column(
        LargeBinary().with_variant(MEDIUMBLOB(), "mysql"), deferred=True
    )
