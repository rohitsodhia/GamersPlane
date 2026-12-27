from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import JSON, DateTime, ForeignKey, Index, UniqueConstraint, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin

if TYPE_CHECKING:
    from app.models import SheetTemplate


class SheetTemplateVersion(Base, TimestampMixin):
    """A revision of a template's layout.

    A row with ``published_at`` NULL is the template's draft: the only mutable
    version, at most one per template, with no ``number`` yet. Publishing stamps
    ``published_at`` and assigns the next ``number``; from then on the row is
    immutable so characters pinned to it never see it change.

    Deliberately not soft-deletable: deleting a template must not remove the
    versions characters are pinned to.
    """

    __tablename__ = "sheet_template_versions"
    __table_args__ = (
        UniqueConstraint("sheet_template_id", "number"),
        Index(
            "uq_sheet_template_versions_draft",
            "sheet_template_id",
            unique=True,
            postgresql_where=text("published_at IS NULL"),
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    sheet_template_id: Mapped[int] = mapped_column(
        ForeignKey("sheet_templates.id"), index=True
    )
    sheet_template: Mapped[SheetTemplate] = relationship(back_populates="versions")
    number: Mapped[int | None] = mapped_column(nullable=True)
    schema_version: Mapped[int] = mapped_column()
    layout: Mapped[dict] = mapped_column(JSON(), default=dict, deferred=True)
    # Rich-text (Tiptap) JSON, like the template's description. Written while the
    # version is a draft and frozen with it on publish.
    changelog: Mapped[dict | None] = mapped_column(JSON(), nullable=True)
    published_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    @property
    def is_draft(self) -> bool:
        return self.published_at is None
