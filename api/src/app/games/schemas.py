from __future__ import annotations

import datetime
import re
from typing import Annotated, Any, Literal

from annotated_types import Len
from pydantic import ConfigDict, Field, field_validator, model_validator

from app.models import Character
from app.schema_base import SchemaBase, required_str

AllowedSystems = Annotated[list[str], Len(min_length=1)]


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


MAX_DICE_RULES = 100

DIE_PATTERN = re.compile(r"d(%|[1-9][0-9]{0,3})")
FACE_PATTERN = re.compile(
    r"(?:(?:>=|<=|>|<|=)\s*)?[0-9]{1,4}|(?P<low>[0-9]{1,4})\s*-\s*(?P<high>[0-9]{1,4})"
)
DICE_STYLE_COLORS = {"success", "fail", "info"}
DICE_STYLES = DICE_STYLE_COLORS | {"bold", "underline", "invert"}


class DiceRule(SchemaBase):
    """How the frontend displays a die that lands on a matching face."""

    model_config = ConfigDict(extra="forbid")

    die: str
    face: str
    style: str | None = None
    reason: str | None = Field(default=None, max_length=100)
    append_text: str | None = Field(default=None, max_length=40)
    replace_text: str | None = Field(default=None, max_length=40)
    hide_total: bool = False

    @field_validator("die", "face", mode="before")
    @classmethod
    def strip_required(cls, value: Any) -> Any:
        return value.strip() if isinstance(value, str) else value

    # Stripped before validation so the length limits apply to what gets stored
    @field_validator("style", "reason", "append_text", "replace_text", mode="before")
    @classmethod
    def blank_as_absent(cls, value: Any) -> Any:
        return (value.strip() or None) if isinstance(value, str) else value

    @field_validator("die")
    @classmethod
    def check_die(cls, value: str) -> str:
        match = DIE_PATTERN.fullmatch(value)
        if not match or (match[1] != "%" and not 2 <= int(match[1]) <= 1000):
            raise ValueError("Die must be d2 to d1000, or d%")
        return value

    @field_validator("face")
    @classmethod
    def check_face(cls, value: str) -> str:
        match = FACE_PATTERN.fullmatch(value)
        if not match:
            raise ValueError("Face must look like 20, >=5, <3, or 4-6")
        if match["low"] and int(match["low"]) > int(match["high"]):
            raise ValueError("A face range must go from low to high")
        return "".join(value.split())

    @field_validator("style")
    @classmethod
    def check_style(cls, value: str | None) -> str | None:
        if value is None:
            return None
        words = list(dict.fromkeys(value.split()))
        if not DICE_STYLES.issuperset(words):
            raise ValueError(
                "Style may only use success, fail, info, bold, underline, and invert"
            )
        if len(DICE_STYLE_COLORS.intersection(words)) > 1:
            raise ValueError("Style may only have one of success, fail, and info")
        return " ".join(words)

    @model_validator(mode="after")
    def check_has_effect(self) -> DiceRule:
        if not (self.style or self.append_text or self.replace_text or self.hide_total):
            raise ValueError(
                "A rule needs a style, added text, replacement text, or a hidden total"
            )
        return self


class AdvancedOptionsInput(SchemaBase):
    """What a client may send. The background's image isn't part of it."""

    model_config = ConfigDict(extra="forbid")

    background: BackgroundSettings | None = None
    dice_rules: list[DiceRule] | None = Field(default=None, max_length=MAX_DICE_RULES)


class BackgroundData(BackgroundSettings):
    url: str


class AdvancedOptionsData(SchemaBase):
    background: BackgroundData | None
    dice_rules: list[DiceRule] = []


class NewGameInput(SchemaBase):
    title: str = required_str("Title", max_length=50)
    system_id: str
    allowed_systems: AllowedSystems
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
    # False leaves out everything but the game's basic facts.
    can_view: bool
    title: str
    system: str
    allowed_systems: list[str]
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
    title: str = required_str("Title", max_length=50)
    system_id: str
    allowed_systems: AllowedSystems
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
