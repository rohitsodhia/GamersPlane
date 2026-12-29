from __future__ import annotations

from datetime import datetime

from pydantic import field_validator

from app.models import SheetTemplate
from app.schema_base import SchemaBase, filtered_str


class UserData(SchemaBase):
    id: int
    username: str


class SystemData(SchemaBase):
    id: str
    name: str
    has_logo: bool


class _NamedInput(SchemaBase):
    # The default is validated, so a missing name gets the same message as a blank one.
    name: str = filtered_str(default="", validate_default=True)

    @field_validator("name", mode="before")
    @classmethod
    def _name_required(cls, value: object) -> object:
        if value is None or (isinstance(value, str) and not value.strip()):
            raise ValueError("Name is required.")
        return value


class CreateSheetTemplateInput(_NamedInput):
    system_id: str


class CreateSheetTemplateResponse(SchemaBase):
    id: int


class CopiedTemplateCharacterData(SchemaBase):
    id: int
    label: str


class CopySheetTemplateResponse(SchemaBase):
    id: int
    # Only filled when copying a deleted template: the caller's characters on the
    # copied version, which can move to the copy (it's published right away).
    characters: list[CopiedTemplateCharacterData]


class BasicSheetTemplateData(SchemaBase):
    id: int
    name: str
    creator: UserData
    system: SystemData
    description: dict | None
    status: SheetTemplate.Status
    favorited: bool


class GetMySheetTemplatesResponse(SchemaBase):
    sheet_templates: list[BasicSheetTemplateData]
    total: int
    page: int


class GetMySheetTemplateSystemsResponse(SchemaBase):
    systems: list[SystemData]


class LibraryUserData(SchemaBase):
    id: int
    username: str


class LibrarySheetTemplateData(SchemaBase):
    id: int
    name: str
    system: SystemData
    creator: LibraryUserData
    description: dict | None
    status: SheetTemplate.Status
    favorited: bool


class GetLibraryResponse(SchemaBase):
    sheet_templates: list[LibrarySheetTemplateData]
    total: int
    page: int


class ToggleSheetTemplateFavoriteResponse(SchemaBase):
    favorited: bool


class UpdateSheetTemplateInput(_NamedInput):
    description: dict | None = None
    layout: dict
    # Saved on the draft; ignored when the save doesn't start or update one.
    changelog: dict | None = None


class UpdateSheetTemplateStatusInput(SchemaBase):
    status: SheetTemplate.Status

    # Official and retired are admin-managed, so they can't be set here.
    @field_validator("status")
    @classmethod
    def _user_settable(cls, value: SheetTemplate.Status) -> SheetTemplate.Status:
        if value not in (SheetTemplate.Status.PRIVATE, SheetTemplate.Status.PUBLIC):
            raise ValueError("Status must be private or public")
        return value


class RemovedFieldData(SchemaBase):
    id: str
    # The field's value path in the published layout, e.g. `abilities.str`.
    label: str
    # Still in the draft, but its saved values are stored somewhere else now.
    moved: bool = False


class GetSheetTemplateResponse(SchemaBase):
    id: int
    creator: UserData
    forked_from_id: int | None = None
    name: str
    system: SystemData
    description: dict | None
    version_id: int
    version_number: int | None
    # The template's newest published number, whichever version is returned;
    # `None` until the first publish. A draft will publish as this + 1.
    latest_version_number: int | None
    is_draft: bool
    changelog: dict | None
    layout: dict
    status: SheetTemplate.Status
    # Only set on a draft: fields in the latest published version that the
    # draft no longer has, or has moved, so the author can be warned before
    # publishing.
    removed_fields: list[RemovedFieldData] = []
    # Only filled by the GET; the creator-only write routes leave it out.
    favorited: bool | None = None


class PublishedVersionData(SchemaBase):
    number: int
    published_at: datetime
    changelog: dict | None


class GetSheetTemplateVersionsResponse(SchemaBase):
    # Published versions only, newest first; drafts have no history yet.
    versions: list[PublishedVersionData]


class PublishSheetTemplateResponse(GetSheetTemplateResponse):
    # Field ids (see `layout_ids.py`) new to this version / missing from it,
    # relative to the previously published version -- lets the publish UI show
    # the author what changed before they confirm.
    added_field_ids: list[str]
    removed_field_ids: list[str]
