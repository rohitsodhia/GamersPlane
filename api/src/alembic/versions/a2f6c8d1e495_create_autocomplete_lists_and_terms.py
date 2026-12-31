"""create autocomplete lists and terms

Revision ID: a2f6c8d1e495
Revises: d7f3b9a2c481
Create Date: 2026-12-30 12:00:00.000000

"""

from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op


revision: str = "a2f6c8d1e495"
down_revision: Union[str, None] = "d7f3b9a2c481"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "autocomplete_lists",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("system_id", sa.String(length=20), nullable=False),
        sa.Column("key", sa.String(length=30), nullable=False),
        sa.Column("label", sa.String(length=50), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.ForeignKeyConstraint(["system_id"], ["systems.id"]),
        sa.UniqueConstraint(
            "system_id", "key", name="uq_autocomplete_lists_system_key"
        ),
    )
    op.create_table(
        "autocomplete_terms",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("list_id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("search_name", sa.String(length=100), nullable=False),
        sa.Column("status", sa.String(length=10), nullable=False),
        sa.Column("use_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.ForeignKeyConstraint(["list_id"], ["autocomplete_lists.id"]),
        sa.UniqueConstraint(
            "list_id", "search_name", name="uq_autocomplete_terms_list_search_name"
        ),
    )


def downgrade() -> None:
    op.drop_table("autocomplete_terms")
    op.drop_table("autocomplete_lists")
