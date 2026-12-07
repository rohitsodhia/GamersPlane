"""create character avatars table

Revision ID: b1da12dcebde
Revises: a7c37f2c3553
Create Date: 2026-09-12 01:03:50.355704

"""

from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op


revision: str = "b1da12dcebde"
down_revision: Union[str, None] = "a7c37f2c3553"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "character_avatars",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("character_id", sa.Integer(), nullable=False),
        sa.Column("ext", sa.String(length=5), nullable=False),
        sa.Column("is_primary", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["character_id"],
            ["characters.id"],
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_foreign_key(
        "posts_posted_avatar_id_fkey",
        "posts",
        "character_avatars",
        ["posted_avatar_id"],
        ["id"],
        ondelete="SET NULL",
    )


def downgrade() -> None:
    op.drop_constraint("posts_posted_avatar_id_fkey", "posts", type_="foreignkey")
    op.drop_table("character_avatars")
