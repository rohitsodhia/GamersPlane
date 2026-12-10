"""create NPC tags and quick NPC access

Revision ID: b8d2f5a96c13
Revises: e1f4a7c2b936
Create Date: 2026-12-09 10:12:07.331845

"""

from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op


revision: str = "b8d2f5a96c13"
down_revision: Union[str, None] = "e1f4a7c2b936"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "npc_tags",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("game_id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=50), nullable=False),
        sa.ForeignKeyConstraint(["game_id"], ["games.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("game_id", "name", name="uq_npc_tags_game_id_name"),
    )
    op.create_index(op.f("ix_npc_tags_game_id"), "npc_tags", ["game_id"])
    op.create_table(
        "quick_npc_tags",
        sa.Column("npc_id", sa.Integer(), nullable=False),
        sa.Column("tag_id", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(["npc_id"], ["quick_npcs.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["tag_id"], ["npc_tags.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("npc_id", "tag_id"),
    )
    op.create_index(op.f("ix_quick_npc_tags_tag_id"), "quick_npc_tags", ["tag_id"])
    op.create_table(
        "quick_npc_access",
        sa.Column("npc_id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(["npc_id"], ["quick_npcs.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("npc_id", "user_id"),
    )
    op.create_index(
        "ix_quick_npc_access_user_id_npc_id",
        "quick_npc_access",
        ["user_id", "npc_id"],
    )


def downgrade() -> None:
    op.drop_index("ix_quick_npc_access_user_id_npc_id", table_name="quick_npc_access")
    op.drop_table("quick_npc_access")
    op.drop_index(op.f("ix_quick_npc_tags_tag_id"), table_name="quick_npc_tags")
    op.drop_table("quick_npc_tags")
    op.drop_index(op.f("ix_npc_tags_game_id"), table_name="npc_tags")
    op.drop_table("npc_tags")
