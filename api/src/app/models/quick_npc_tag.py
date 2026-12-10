from sqlalchemy import ForeignKey
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class QuickNPCTag(Base):
    __tablename__ = "quick_npc_tags"

    npc_id: Mapped[int] = mapped_column(
        ForeignKey("quick_npcs.id", ondelete="CASCADE"), primary_key=True
    )
    tag_id: Mapped[int] = mapped_column(
        ForeignKey("npc_tags.id", ondelete="CASCADE"), primary_key=True, index=True
    )
