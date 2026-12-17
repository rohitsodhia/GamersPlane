from __future__ import annotations

import datetime
from typing import Annotated, Literal

from annotated_types import Len
from pydantic import ConfigDict, Field

from app.models import Character
from app.schema_base import SchemaBase, filtered_str

AllowedCharSheets = Annotated[list[str], Len(min_length=1)]


BACKGROUND_IMAGE_PATTERN = r"^[a-f0-9]{32}\.(jpg|png|webp)$"


class BackgroundSettings(SchemaBase):
    """How a game's background image is shown: presets only, no free-form CSS."""

    model_config = ConfigDict(extra="forbid")

    position: Literal[
        "center",
        "top",
        "bottom",
        "left",
        "right",
        "top left",
        "top right",
        "bottom left",
        "bottom right",
    ] = "top"
    size: Literal["width", "cover", "contain"] = "width"
    fixed: bool = True
    color: str | None = Field(default=None, pattern=r"^#[0-9a-f]{6}$")


class BackgroundOptions(BackgroundSettings):
    """The stored shape. ``image`` is only ever set by the upload endpoint.
    Extra keys are ignored on read so a dropped setting (``repeat``) doesn't make
    an already-stored background disappear."""

    model_config = ConfigDict(extra="ignore")

    image: str = Field(pattern=BACKGROUND_IMAGE_PATTERN)


class AdvancedOptionsInput(SchemaBase):
    """What a client may send. The background's image isn't part of it."""

    model_config = ConfigDict(extra="forbid")

    background: BackgroundSettings | None = None


class BackgroundData(BackgroundSettings):
    url: str


class AdvancedOptionsData(SchemaBase):
    background: BackgroundData | None


class NewGameInput(SchemaBase):
    title: str = filtered_str()
    system_id: str
    allowed_char_sheets: AllowedCharSheets
    post_frequency: str
    num_players: int
    chars_per_player: int
    description: dict | None
    char_gen_info: dict | None
    public: bool
    recruitment_thread_id: int | None
    advanced_options: AdvancedOptionsInput | None


class GameIdResponse(SchemaBase):
    id: int


class UserData(SchemaBase):
    id: int
    username: str


class PostFrequencyData(SchemaBase):
    times_per: int
    per_period: Literal["d", "w"]


PlayerState = Literal["invited", "applied", "accepted"]


class PlayerCharacterData(SchemaBase):
    id: int
    label: str
    # The in-game name others should see; None for characters without one.
    name: str | None
    type: Character.Type
    approved: bool
    # Whether the viewer may open the character's page.
    can_view: bool


class PlayerData(SchemaBase):
    id: int
    username: str
    is_gm: bool
    gm_invited: bool
    gm_transfer_offered: bool
    state: PlayerState
    characters: list[PlayerCharacterData]


class GetGameResponse(SchemaBase):
    id: int
    title: str
    system: str
    allowed_char_sheets: list[str]
    gm: UserData
    created: datetime.datetime
    end: datetime.datetime | None
    post_frequency: PostFrequencyData
    num_players: int
    chars_per_player: int
    description: dict | None
    # Plain text of the description for a meta description.
    summary: str
    char_gen_info: dict | None
    root_forum_id: int
    status: Literal["open", "closed"]
    public: bool
    recruitment_thread_id: int | None
    advanced_options: AdvancedOptionsData | None
    retired: datetime.datetime | None
    players: list[PlayerData]
    viewer_state: PlayerState | None
    favorited: bool


class GameData(SchemaBase):
    id: int
    title: str
    system: str
    gm: UserData
    post_frequency: PostFrequencyData
    num_players: int
    player_count: int
    forum_id: int
    is_retired: bool
    status: Literal["open", "closed"]
    public: bool
    favorited: bool


class MyGameData(GameData):
    is_gm: bool
    # Lets the client re-sort after a favorite toggle with the same key as the API.
    system_sort_name: str
    # The latest post in any of the game's forums; null if it has none.
    last_activity: datetime.datetime | None
    # Whether the game's forum (with its readable subforums) has unread posts.
    has_unread: bool


class GetGamesResponse(SchemaBase):
    games: list[GameData]
    count: int
    page: int


class GetMyGamesResponse(SchemaBase):
    games: list[MyGameData]


class GetLatestGamesResponse(SchemaBase):
    games: list[GameData]


class FavoriteGameResponse(SchemaBase):
    favorite: bool


class InvitePlayerInput(SchemaBase):
    username: str


class SubmitCharacterInput(SchemaBase):
    character_id: int


class UpdateGameInput(SchemaBase):
    title: str = filtered_str()
    system_id: str
    allowed_char_sheets: AllowedCharSheets
    post_frequency: str
    num_players: int
    chars_per_player: int
    description: dict | None
    char_gen_info: dict | None
    public: bool
    recruitment_thread_id: int | None
    advanced_options: AdvancedOptionsInput | None


class DeckData(SchemaBase):
    id: int
    label: str
    type: str
    size: int
    position: int
    permissions: list[int]


class GetDecksResponse(SchemaBase):
    decks: list[DeckData]


class GetDeckResponse(SchemaBase):
    deck: DeckData


class CreateDecksInput(SchemaBase):
    label: str
    type: str
    permissions: list[int]


class CreateDecksResponse(SchemaBase):
    id: int
