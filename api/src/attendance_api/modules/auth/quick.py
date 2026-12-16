"""Short-lived roster access. These tokens are never accepted by normal account routes."""

from collections import OrderedDict
from datetime import datetime
from threading import Lock
from time import monotonic

from sqlalchemy import select
from sqlalchemy.orm import Session

from attendance_api.errors import ApiError
from attendance_api.models import QuickSession, QuickWindow, User
from attendance_api.models.base import utc_now

# Bound failed attempts per source and student number without locking the password account.
_failures: OrderedDict[str, list[float]] = OrderedDict()
_guard = Lock()


def limit_attempts(ip: str, number: str, *, failed: bool = False) -> None:
    now = monotonic()
    with _guard:
        for key, limit in ((f"ip:{ip}", 60), (f"student:{number.lower()}", 8)):
            recent = [t for t in _failures.get(key, []) if now - t < 60]
            if not failed and len(recent) >= limit:
                raise ApiError(429, "TOO_MANY_ATTEMPTS", "尝试过多，请稍后重试")
            if failed:
                _failures[key] = [*recent, now]
                _failures.move_to_end(key)
                if len(_failures) > 4096:
                    _failures.popitem(last=False)


def window_end(db: Session, *, lock: bool = False) -> datetime | None:
    query = select(QuickWindow.ends_at).where(QuickWindow.id == 1)
    end = db.scalar(query.with_for_update(read=True) if lock else query)
    return end if end and end > utc_now() else None


def disabled(db: Session, student_id: str) -> bool:
    return (
        db.scalar(select(User.id).where(User.student_id == student_id, User.status != "ACTIVE"))
        is not None
    )


def check_session(db: Session, digest: str, *, lock: bool = False) -> QuickSession:
    end = window_end(db, lock=lock)
    query = select(QuickSession).where(QuickSession.token_hash == digest)
    session = db.scalar(query.with_for_update(read=True) if lock else query)
    if not end or not session or disabled(db, session.student_id):
        raise ApiError(401, "QUICK_EXPIRED", "快捷登录已失效，请用密码登录")
    return session
