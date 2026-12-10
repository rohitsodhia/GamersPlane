from sqlalchemy import ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class NPCTag(Base):
    __tablename__ = "npc_tags"
    __table_args__ = (
        UniqueConstraint("game_id", "name", name="uq_npc_tags_game_id_name"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    game_id: Mapped[int] = mapped_column(ForeignKey("games.id"), index=True)
    name: Mapped[str] = mapped_column(String(50))
