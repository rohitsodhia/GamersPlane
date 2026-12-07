"""Create player model

Revision ID: 12a1141cdc10
Revises: 43a15a5a15ae
Create Date: 2026-08-21 02:27:33.444321

"""

from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op

revision: str = "12a1141cdc10"
down_revision: Union[str, None] = "43a15a5a15ae"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "players",
        sa.Column("game_id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("state", sa.String(8), nullable=False),
        sa.Column("is_gm", sa.Boolean(), nullable=False),
        sa.Column("gm_invited", sa.Boolean(), nullable=False),
        sa.Column("gm_transfer_offered", sa.Boolean(), nullable=False),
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
        sa.PrimaryKeyConstraint("game_id", "user_id"),
    )


def downgrade() -> None:
    op.drop_table("players")
