from sqlalchemy import ForeignKey, Index
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class QuickNPCAccess(Base):
    __tablename__ = "quick_npc_access"
    __table_args__ = (Index("ix_quick_npc_access_user_id_npc_id", "user_id", "npc_id"),)

    npc_id: Mapped[int] = mapped_column(
        ForeignKey("quick_npcs.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
