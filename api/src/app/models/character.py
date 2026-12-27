from __future__ import annotations

from typing import TYPE_CHECKING

from sqlalchemy import JSON, ForeignKey, String, false
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.helpers.enums import LabelEnum, LabelEnumType
from app.models.base import Base, SoftDeleteMixin, TimestampMixin

if TYPE_CHECKING:
    from app.models import (
        CharacterAvatar,
        SheetTemplate,
        SheetTemplateVersion,
        User,
    )


class Character(Base, SoftDeleteMixin, TimestampMixin):
    __tablename__ = "characters"

    class Type(LabelEnum):
        PC = "pc", "PC"
        NPC = "npc", "NPC"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    user: Mapped[User] = relationship()
    sheet_template_id: Mapped[int] = mapped_column(ForeignKey("sheet_templates.id"))
    sheet_template: Mapped[SheetTemplate] = relationship()
    sheet_template_version_id: Mapped[int] = mapped_column(
        ForeignKey("sheet_template_versions.id")
    )
    sheet_template_version: Mapped[SheetTemplateVersion] = relationship()
    label: Mapped[str] = mapped_column()
    name: Mapped[str] = mapped_column(nullable=True)
    type: Mapped[Type] = mapped_column(LabelEnumType(Type, String(5)))
    values: Mapped[dict | None] = mapped_column(JSON(), nullable=True)
    avatars: Mapped[list[CharacterAvatar]] = relationship(back_populates="character")
    in_library: Mapped[bool] = mapped_column(default=False, server_default=false())
    # Set once the character is submitted to a game; `approved` marks the GM
    # accepting it. A pending submission still counts as being in the game.
    game_id: Mapped[int | None] = mapped_column(ForeignKey("games.id"), nullable=True)
    approved: Mapped[bool] = mapped_column(default=False, server_default=false())
