from __future__ import annotations

from typing import TYPE_CHECKING

from sqlalchemy import JSON, ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.helpers.enums import LabelEnum, LabelEnumType
from app.models.base import Base, SoftDeleteMixin, TimestampMixin

if TYPE_CHECKING:
    from app.models import SheetTemplateVersion, System, User


class SheetTemplate(Base, SoftDeleteMixin, TimestampMixin):
    __tablename__ = "sheet_templates"

    class Status(LabelEnum):
        PRIVATE = "private", "Private"  # creator only
        PUBLIC = "public", "Public"  # anyone can use
        OFFICIAL = "official", "Official"  # site-blessed, in the picker
        RETIRED = "retired", "Retired"  # superseded by a newer version

    id: Mapped[int] = mapped_column(primary_key=True)
    creator_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    creator: Mapped[User] = relationship()
    # The template this one was forked from (immediate parent); None for originals.
    forked_from_id: Mapped[int | None] = mapped_column(
        ForeignKey("sheet_templates.id"), index=True
    )
    name: Mapped[str] = mapped_column()
    system_id: Mapped[str] = mapped_column(
        String(20), ForeignKey("systems.id"), index=True
    )
    system: Mapped[System] = relationship()
    # ProseMirror/Tiptap document, same shape as `Post.body`.
    description: Mapped[dict | None] = mapped_column(JSON(), nullable=True)
    versions: Mapped[list[SheetTemplateVersion]] = relationship(
        back_populates="sheet_template", order_by="SheetTemplateVersion.id"
    )
    status: Mapped[Status] = mapped_column(
        LabelEnumType(Status, String(12)), default=Status.PRIVATE, index=True
    )

    @property
    def is_public(self) -> bool:
        return self.status in (self.Status.PUBLIC, self.Status.OFFICIAL)
