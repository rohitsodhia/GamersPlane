from __future__ import annotations

from typing import TYPE_CHECKING

from sqlalchemy import ForeignKey
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin

if TYPE_CHECKING:
    from app.models import SheetTemplate


class SheetTemplateFavorite(Base, TimestampMixin):
    __tablename__ = "sheet_template_favorites"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), primary_key=True)
    sheet_template_id: Mapped[int] = mapped_column(
        ForeignKey("sheet_templates.id"), primary_key=True
    )
    sheet_template: Mapped[SheetTemplate] = relationship(
        "SheetTemplate", foreign_keys=[sheet_template_id]
    )
