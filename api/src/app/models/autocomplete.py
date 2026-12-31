from __future__ import annotations

from sqlalchemy import ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.helpers.enums import LabelEnum, LabelEnumType
from app.models.base import Base, TimestampMixin


class AutocompleteList(Base, TimestampMixin):
    __tablename__ = "autocomplete_lists"
    __table_args__ = (
        UniqueConstraint("system_id", "key", name="uq_autocomplete_lists_system_key"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    system_id: Mapped[str] = mapped_column(String(20), ForeignKey("systems.id"))
    # What a template's `autocomplete` names.
    key: Mapped[str] = mapped_column(String(30))
    label: Mapped[str] = mapped_column(String(50))


class AutocompleteTerm(Base, TimestampMixin):
    __tablename__ = "autocomplete_terms"
    __table_args__ = (
        UniqueConstraint(
            "list_id", "search_name", name="uq_autocomplete_terms_list_search_name"
        ),
    )

    class Status(LabelEnum):
        PENDING = "pending", "Pending"
        APPROVED = "approved", "Approved"
        # Kept, so the same value isn't queued again.
        REJECTED = "rejected", "Rejected"

    id: Mapped[int] = mapped_column(primary_key=True)
    list_id: Mapped[int] = mapped_column(ForeignKey("autocomplete_lists.id"))
    name: Mapped[str] = mapped_column(String(100))
    search_name: Mapped[str] = mapped_column(String(100))
    status: Mapped[Status] = mapped_column(
        LabelEnumType(Status, String(10)), default=Status.PENDING
    )
    use_count: Mapped[int] = mapped_column(default=0, server_default="0")
