from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import DateTime, ForeignKey, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.helpers.enums import LabelEnum, LabelEnumType
from app.models.base import Base

if TYPE_CHECKING:
    from app.models import User


class UserModAction(Base):
    """An append-only moderation log entry about a user. Internal: never shown to
    the user it's about."""

    class Types(LabelEnum):
        NOTE = "note", "Note"
        WARNING = "warning", "Warning"
        BAN = "ban", "Ban"
        UNBAN = "unban", "Unban"

    __tablename__ = "user_mod_actions"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    actor_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    actor: Mapped[User] = relationship(foreign_keys=[actor_id])
    action_type: Mapped[Types] = mapped_column(LabelEnumType(Types, String(10)))
    body: Mapped[str | None] = mapped_column(Text(), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), insert_default=func.now()
    )
