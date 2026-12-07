"""Create game and character favorites tables

Revision ID: 8b16c637a42c
Revises: 12a1141cdc10
Create Date: 2026-08-23 02:14:56.703593

"""

from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op

revision: str = "8b16c637a42c"
down_revision: Union[str, None] = "12a1141cdc10"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "favorite_games",
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("game_id", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["game_id"],
            ["games.id"],
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
        ),
        sa.PrimaryKeyConstraint("user_id", "game_id"),
    )


def downgrade() -> None:
    op.drop_table("favorite_games")
