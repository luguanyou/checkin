from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from attendance_api.models.base import MYSQL_TABLE_OPTIONS, Base


class QuickWindow(Base):
    __tablename__ = "quick_window"
    __table_args__ = MYSQL_TABLE_OPTIONS

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    ends_at: Mapped[datetime | None] = mapped_column(DateTime)


class QuickSession(Base):
    __tablename__ = "quick_sessions"
    __table_args__ = MYSQL_TABLE_OPTIONS

    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    student_id: Mapped[str] = mapped_column(ForeignKey("students.id", ondelete="CASCADE"))
    issued_at: Mapped[datetime] = mapped_column(DateTime)
    ip_address: Mapped[str] = mapped_column(String(45))
