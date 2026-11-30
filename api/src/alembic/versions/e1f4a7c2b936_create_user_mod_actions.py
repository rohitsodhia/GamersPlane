"""create user mod actions

Revision ID: e1f4a7c2b936
Revises: c6d1e8a35f27
Create Date: 2026-11-30 12:00:00.000000

"""

from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op


# revision identifiers, used by Alembic.
revision: str = "e1f4a7c2b936"
down_revision: Union[str, None] = "c6d1e8a35f27"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "user_mod_actions",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("actor_id", sa.Integer(), nullable=False),
        sa.Column("action_type", sa.String(length=10), nullable=False),
        sa.Column("body", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"]),
        sa.ForeignKeyConstraint(["actor_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_user_mod_actions_user_id", "user_mod_actions", ["user_id"])


def downgrade() -> None:
    op.drop_index("ix_user_mod_actions_user_id", table_name="user_mod_actions")
    op.drop_table("user_mod_actions")
