"""rename character sheets to sheet templates

Revision ID: d7f3b9a2c481
Revises: b8d2f5a96c13
Create Date: 2026-12-27 10:00:00.000000

"""

from typing import Sequence, Union

from alembic import op

revision: str = "d7f3b9a2c481"
down_revision: Union[str, None] = "b8d2f5a96c13"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


# (old, new)
TABLES = [
    ("character_sheets", "sheet_templates"),
    ("character_sheet_versions", "sheet_template_versions"),
    ("character_sheet_favorites", "sheet_template_favorites"),
    ("game_allowed_char_sheets", "game_allowed_systems"),
]

# (new table name, old column, new column)
COLUMNS = [
    ("sheet_template_versions", "character_sheet_id", "sheet_template_id"),
    ("sheet_template_favorites", "character_sheet_id", "sheet_template_id"),
    ("characters", "character_sheet_id", "sheet_template_id"),
    ("characters", "character_sheet_version_id", "sheet_template_version_id"),
]

SEQUENCES = [
    ("character_sheets_id_seq", "sheet_templates_id_seq"),
    ("character_sheet_versions_id_seq", "sheet_template_versions_id_seq"),
]

# Indexes that don't back a constraint; renaming a constraint renames its index.
INDEXES = [
    ("ix_character_sheets_forked_from_id", "ix_sheet_templates_forked_from_id"),
    ("ix_character_sheets_system_id", "ix_sheet_templates_system_id"),
    ("ix_character_sheets_status", "ix_sheet_templates_status"),
    (
        "ix_character_sheet_versions_character_sheet_id",
        "ix_sheet_template_versions_sheet_template_id",
    ),
    ("uq_character_sheet_versions_draft", "uq_sheet_template_versions_draft"),
]

# (new table name, old constraint, new constraint). Postgres 18 also names NOT
# NULL constraints after the table and column, and renaming neither updates them.
CONSTRAINTS = [
    ("sheet_templates", "character_sheets_pkey", "sheet_templates_pkey"),
    (
        "sheet_templates",
        "character_sheets_creator_id_fkey",
        "sheet_templates_creator_id_fkey",
    ),
    (
        "sheet_templates",
        "character_sheets_forked_from_id_fkey",
        "sheet_templates_forked_from_id_fkey",
    ),
    (
        "sheet_templates",
        "character_sheets_system_id_fkey",
        "sheet_templates_system_id_fkey",
    ),
    *[
        (
            "sheet_templates",
            f"character_sheets_{column}_not_null",
            f"sheet_templates_{column}_not_null",
        )
        for column in (
            "id",
            "creator_id",
            "name",
            "system_id",
            "status",
            "created_at",
            "updated_at",
        )
    ],
    (
        "sheet_template_versions",
        "character_sheet_versions_pkey",
        "sheet_template_versions_pkey",
    ),
    (
        "sheet_template_versions",
        "character_sheet_versions_character_sheet_id_fkey",
        "sheet_template_versions_sheet_template_id_fkey",
    ),
    (
        "sheet_template_versions",
        "character_sheet_versions_character_sheet_id_number_key",
        "sheet_template_versions_sheet_template_id_number_key",
    ),
    (
        "sheet_template_versions",
        "character_sheet_versions_character_sheet_id_not_null",
        "sheet_template_versions_sheet_template_id_not_null",
    ),
    *[
        (
            "sheet_template_versions",
            f"character_sheet_versions_{column}_not_null",
            f"sheet_template_versions_{column}_not_null",
        )
        for column in ("id", "schema_version", "layout", "created_at", "updated_at")
    ],
    (
        "sheet_template_favorites",
        "character_sheet_favorites_pkey",
        "sheet_template_favorites_pkey",
    ),
    (
        "sheet_template_favorites",
        "character_sheet_favorites_character_sheet_id_fkey",
        "sheet_template_favorites_sheet_template_id_fkey",
    ),
    (
        "sheet_template_favorites",
        "character_sheet_favorites_user_id_fkey",
        "sheet_template_favorites_user_id_fkey",
    ),
    (
        "sheet_template_favorites",
        "character_sheet_favorites_character_sheet_id_not_null",
        "sheet_template_favorites_sheet_template_id_not_null",
    ),
    *[
        (
            "sheet_template_favorites",
            f"character_sheet_favorites_{column}_not_null",
            f"sheet_template_favorites_{column}_not_null",
        )
        for column in ("user_id", "created_at", "updated_at")
    ],
    (
        "game_allowed_systems",
        "game_allowed_char_sheets_pkey",
        "game_allowed_systems_pkey",
    ),
    (
        "game_allowed_systems",
        "game_allowed_char_sheets_game_id_fkey",
        "game_allowed_systems_game_id_fkey",
    ),
    (
        "game_allowed_systems",
        "game_allowed_char_sheets_system_id_fkey",
        "game_allowed_systems_system_id_fkey",
    ),
    (
        "game_allowed_systems",
        "game_allowed_char_sheets_game_id_not_null",
        "game_allowed_systems_game_id_not_null",
    ),
    (
        "game_allowed_systems",
        "game_allowed_char_sheets_system_id_not_null",
        "game_allowed_systems_system_id_not_null",
    ),
    (
        "characters",
        "characters_character_sheet_id_fkey",
        "characters_sheet_template_id_fkey",
    ),
    (
        "characters",
        "characters_character_sheet_version_id_fkey",
        "characters_sheet_template_version_id_fkey",
    ),
    (
        "characters",
        "characters_character_sheet_id_not_null",
        "characters_sheet_template_id_not_null",
    ),
    (
        "characters",
        "characters_character_sheet_version_id_not_null",
        "characters_sheet_template_version_id_not_null",
    ),
]

# Indexes keep their own copy of each column's name, which renaming the table's
# column leaves behind.
INDEXES_ON_TEMPLATE_ID = [
    "sheet_template_versions_sheet_template_id_number_key",
    "ix_sheet_template_versions_sheet_template_id",
    "uq_sheet_template_versions_draft",
    "sheet_template_favorites_pkey",
]


def upgrade() -> None:
    for old, new in TABLES:
        op.rename_table(old, new)
    for table, old, new in COLUMNS:
        op.alter_column(table, old, new_column_name=new)
    for old, new in SEQUENCES:
        op.execute(f"ALTER SEQUENCE {old} RENAME TO {new}")
    for old, new in INDEXES:
        op.execute(f"ALTER INDEX {old} RENAME TO {new}")
    for table, old, new in CONSTRAINTS:
        op.execute(f"ALTER TABLE {table} RENAME CONSTRAINT {old} TO {new}")
    for index in INDEXES_ON_TEMPLATE_ID:
        op.alter_column(
            index, "character_sheet_id", new_column_name="sheet_template_id"
        )


def downgrade() -> None:
    for index in INDEXES_ON_TEMPLATE_ID:
        op.alter_column(
            index, "sheet_template_id", new_column_name="character_sheet_id"
        )
    for table, old, new in CONSTRAINTS:
        op.execute(f"ALTER TABLE {table} RENAME CONSTRAINT {new} TO {old}")
    for old, new in INDEXES:
        op.execute(f"ALTER INDEX {new} RENAME TO {old}")
    for old, new in SEQUENCES:
        op.execute(f"ALTER SEQUENCE {new} RENAME TO {old}")
    for table, old, new in COLUMNS:
        op.alter_column(table, new, new_column_name=old)
    for old, new in TABLES:
        op.rename_table(new, old)
