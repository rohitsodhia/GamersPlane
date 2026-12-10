from __future__ import annotations

from datetime import datetime
from typing import Annotated

from pydantic import AfterValidator, Field, StringConstraints

from app.schema_base import SchemaBase

# Trimmed before the length check, so a blank name is rejected.
NPCName = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)
]


NPCTagName = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)
]


def _no_duplicates(ids: list[int]) -> list[int]:
    if len(set(ids)) != len(ids):
        raise ValueError("npc_ids can't repeat an NPC")
    return ids


BulkNPCIds = Annotated[
    list[int], Field(min_length=1, max_length=200), AfterValidator(_no_duplicates)
]


class NPCImageData(SchemaBase):
    id: int
    url: str


class ContentNPCData(SchemaBase):
    """A quick NPC named by a speaker or roster block in a post body. Sent even
    after the NPC is deleted, so old posts still render."""

    id: int
    name: str
    image: NPCImageData | None


class LinkImageInput(SchemaBase):
    url: str


class NPCData(SchemaBase):
    id: int
    name: str
    image: NPCImageData | None
    last_used_at: datetime | None
    # Whether the requester may rename, re-image or delete it.
    can_edit: bool
    tags: list[str] = []
    # Only for the primary GM of a game's NPC; null for everyone else.
    access_user_ids: list[int] | None = None


class UpdateNPCInput(SchemaBase):
    # Absent leaves a field alone; image_id may be null to drop the image, and a
    # tags or access_user_ids list replaces the whole set.
    name: NPCName | None = None
    image_id: int | None = None
    tags: list[NPCTagName] | None = None
    access_user_ids: list[int] | None = None


class PostedNPCInput(SchemaBase):
    """A quick NPC to post as; the matching name + image pair is found or made.
    Tags and access only apply when it is made."""

    name: NPCName
    image_id: int | None = None
    tags: list[NPCTagName] = []
    access_user_ids: list[int] | None = None


class BulkNPCUpdateInput(SchemaBase):
    npc_ids: BulkNPCIds
    add_tags: list[NPCTagName] = []
    remove_tags: list[NPCTagName] = []
    grant_user_ids: list[int] = []
    revoke_user_ids: list[int] = []


class BulkNPCDeleteInput(SchemaBase):
    npc_ids: BulkNPCIds
