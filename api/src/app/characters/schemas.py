from __future__ import annotations

import json
from datetime import datetime

from pydantic import Field, field_validator

from app.models import Character
from app.schema_base import (
    DEFAULT_PIPELINES,
    SchemaBase,
    filtered_str,
    not_blank,
    required_str,
)

# Serialized size cap on a character's `values` document, measured as the
# `json.dumps` length (non-ASCII is escaped, so this over- rather than
# under-counts the stored bytes).
MAX_VALUES_SIZE = 512 * 1024


class SystemData(SchemaBase):
    id: str
    name: str
    has_logo: bool


class UserData(SchemaBase):
    id: int
    username: str
    avatar: str


class CreateCharacterInput(SchemaBase):
    label: str = required_str("Label")
    sheet_template_id: int
    type: Character.Type = Character.Type.PC


class CreateCharacterResponse(SchemaBase):
    id: int


class UpdateCharacterInput(SchemaBase):
    label: str | None = filtered_str([*DEFAULT_PIPELINES, not_blank("Label")])
    type: Character.Type | None = None
    values: dict | None = None

    @field_validator("values")
    @classmethod
    def validate_values_size(cls, v: dict | None) -> dict | None:
        # Keys are checked against the template on save (`character_values.py`),
        # but values themselves aren't, so keep a client from storing an
        # unbounded blob.
        if v is not None and len(json.dumps(v)) > MAX_VALUES_SIZE:
            raise ValueError(
                f"Character values can't exceed {MAX_VALUES_SIZE // 1024} KB"
            )
        return v


class LiveValueInput(SchemaBase):
    # The field's address in the values document: field ids, with a repeater's
    # row index or a grid's row id after each repeater / grid id.
    path: list[str | int] = Field(min_length=1, max_length=32)
    value: str | int | float | bool


class SheetTemplateData(SchemaBase):
    id: int
    name: str
    creator: UserData
    system: SystemData


class CharacterAvatarData(SchemaBase):
    id: int
    url: str
    is_primary: bool


class GetCharacterResponse(SchemaBase):
    id: int
    user_id: int
    label: str
    name: str | None = None
    type: Character.Type
    values: dict | None = None
    in_library: bool
    game_id: int | None = None
    sheet_template_id: int
    # Still filled once the template is deleted; the character keeps working from
    # its pinned version's layout.
    sheet_template: SheetTemplateData
    template_deleted: bool
    # The template version this character is pinned to, and its layout.
    version_id: int
    version_number: int
    layout: dict
    avatars: list[CharacterAvatarData]
    # Whether the viewer may change this character's `live` fields from its
    # display page: the owner, or a GM of the game it's approved in.
    can_edit_live: bool = False


class LibraryUserData(SchemaBase):
    id: int
    username: str


class CharacterListTemplateData(SchemaBase):
    id: int
    name: str
    system: SystemData


class CharacterListItem(SchemaBase):
    id: int
    label: str
    name: str | None
    type: Character.Type
    in_library: bool
    user: LibraryUserData
    sheet_template_id: int
    sheet_template: CharacterListTemplateData
    template_deleted: bool
    favorited: bool


class GetCharactersResponse(SchemaBase):
    characters: list[CharacterListItem]
    total: int
    page: int


class LibraryCharacterData(SchemaBase):
    id: int
    label: str
    system: SystemData
    user: LibraryUserData
    favorited: bool


class GetLibraryResponse(SchemaBase):
    characters: list[LibraryCharacterData]
    total: int
    page: int


class TemplateMoveVersionData(SchemaBase):
    number: int
    published_at: datetime
    changelog: dict | None


class TemplateMoveCopyData(SchemaBase):
    id: int
    name: str
    creator: LibraryUserData
    latest_version_number: int


class GetTemplateMovesResponse(SchemaBase):
    # Upgrades: newer published versions of the character's own template, newest
    # first. Empty once the template is deleted or no longer visible.
    versions: list[TemplateMoveVersionData]
    # Changes: published copies of the character's template, at any depth.
    copies: list[TemplateMoveCopyData]


class HiddenValueData(SchemaBase):
    id: str
    # The field's value path in the character's current layout.
    label: str


class GetTemplateMovePreviewResponse(SchemaBase):
    name: str
    layout: dict
    # Values the character has that the target layout won't show. They stay
    # stored on the character.
    hidden_values: list[HiddenValueData]


class MoveTemplateInput(SchemaBase):
    character_ids: list[int]
    sheet_template_id: int
    version: int


class ToggleCharacterFavoriteResponse(SchemaBase):
    favorited: bool


class UpdateCharacterAvatarResponse(SchemaBase):
    success: bool = True
    avatar: CharacterAvatarData


class DeleteCharacterAvatarResponse(SchemaBase):
    success: bool = True


class SetPrimaryCharacterAvatarResponse(SchemaBase):
    success: bool = True
    avatar: CharacterAvatarData
