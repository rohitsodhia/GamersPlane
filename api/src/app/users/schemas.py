from datetime import datetime
from typing import Literal, Self

from pydantic import model_validator

from app.models import UserModAction
from app.schema_base import SchemaBase, filtered_str, strip_whitespace

MOD_TEXT_MAX = 5000


class ActiveGameData(SchemaBase):
    id: int
    name: str
    isGM: bool
    system: str
    forumId: int | None


class SystemData(SchemaBase):
    id: str
    name: str
    has_logo: bool


class SystemCountData(SchemaBase):
    system: SystemData
    count: int


class SystemsCountData(SchemaBase):
    count: int
    systems: list[SystemCountData]


class UserDict(SchemaBase):
    id: int
    username: str
    avatar: str
    joinDate: datetime
    lastActivity: datetime | None = None
    activated: bool = True
    banned: datetime | None = None
    # Everything below is "full" data: populated by GET /users/{id} always, and by
    # GET /users only when full=true. Optional so response_model_exclude_none can
    # omit it on the lightweight list rows.
    pronouns: str | None = None
    showAge: bool = False
    age: str | None = None
    location: str | None = None
    lookingForAGame: bool | None = None
    gameInterests: str | None = None
    postCount: int | None = None
    communityPostCount: int | None = None
    gamePostCount: int | None = None
    activeGames: list[ActiveGameData] | None = None
    characters: SystemsCountData | None = None
    gmStats: SystemsCountData | None = None


class GetUserResponse(SchemaBase):
    user: UserDict


class SearchUserDict(SchemaBase):
    id: int
    username: str


class SearchUserResponse(SchemaBase):
    user: SearchUserDict


class SearchUsersResponse(SchemaBase):
    users: list[SearchUserDict]


class ModeratorsResponse(SchemaBase):
    moderators: list[SearchUserDict]


class GetUsersResponse(SchemaBase):
    users: list[UserDict]
    count: int
    page: int


class BanUserResponse(SchemaBase):
    banned: datetime | None
    bannedBy: SearchUserDict | None = None


class BanUserInput(SchemaBase):
    reason: str | None = filtered_str([strip_whitespace], max_length=MOD_TEXT_MAX)

    @model_validator(mode="after")
    def blank_reason_is_none(self) -> Self:
        if not self.reason:
            self.reason = None
        return self


class ModActionInput(SchemaBase):
    type: Literal["note", "warning"]
    body: str = filtered_str([strip_whitespace], max_length=MOD_TEXT_MAX)

    @model_validator(mode="after")
    def body_required(self) -> Self:
        if not self.body:
            raise ValueError("Write something for the entry")
        return self


class ModerationUserData(SchemaBase):
    id: int
    username: str
    banned: datetime | None
    bannedBy: SearchUserDict | None
    activated: bool


class ModActionData(SchemaBase):
    id: int
    type: UserModAction.Types
    body: str | None
    createdAt: datetime
    actor: SearchUserDict


class GetModerationResponse(SchemaBase):
    user: ModerationUserData
    actions: list[ModActionData]
