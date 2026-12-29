from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import Field

from app.quick_npcs.schemas import PostedNPCInput, ContentNPCData
from app.schema_base import SchemaBase, filtered_str, required_str, strip_whitespace
from app.threads.option_schemas import ThreadOptionsUpdate
from app.threads.poll_schemas import PollData, PollInput
from app.tools.dice.pbta import RollMode
from app.tools.dice.tor import FeatMode

RollSystem = Literal["basic", "fate", "fengshui", "pbta", "starwarsffg", "tor"]

MAX_ROLLS_PER_REQUEST = 10
MAX_DRAWS_PER_REQUEST = 10


class AuthorData(SchemaBase):
    id: int
    username: str
    avatar: str
    last_activity: datetime | None


class PostRollData(SchemaBase):
    """A roll as one viewer may see it. ``None`` means withheld from this viewer.

    The three ``hide_*`` flags are always sent. See ``redact_roll`` for exactly
    what each one withholds.
    """

    id: int
    type: RollSystem
    reason: str | None
    input: str | None
    options: dict | None
    result: dict | None
    # Only the total-ish values (no faces), sent instead of ``result`` when the dice
    # are hidden but the result isn't.
    summary: dict | None
    hide_reason: bool
    hide_dice: bool
    hide_result: bool


class PostDrawData(SchemaBase):
    """A draw as one viewer may see it. Unrevealed cards are ``None`` unless the
    viewer is the author; the list keeps its length so the UI can show card backs."""

    id: int
    deck_id: int | None
    deck_label: str
    deck_type: str
    reason: str
    cards: list[int | None]
    revealed: list[bool]


class PostedAsData(SchemaBase):
    """The character a post was made as. ``can_view`` says whether this viewer
    may open the character's sheet (its owner, the game's GM, or anyone if it's
    in the library)."""

    id: int
    name: str
    # The avatar shown (the chosen one, else the primary), and its URL.
    avatar_id: int | None
    avatar: str | None
    can_view: bool


class PostedNPCData(SchemaBase):
    """The quick NPC a post was made as. Still sent after the NPC is deleted."""

    id: int
    name: str
    image: str | None


class ContentMentionData(SchemaBase):
    """A user an @mention in a post's body names; the body only holds the id."""

    id: int
    username: str


class PostData(SchemaBase):
    id: int
    title: str
    datestamp: datetime
    author: AuthorData
    # Null for posts made as the author, and when the character is gone or unnamed.
    posted_as: PostedAsData | None = None
    # Set instead of posted_as when the post is as a quick NPC.
    posted_npc: PostedNPCData | None = None
    body: dict
    # The quick NPCs the body's speaker blocks name (deleted ones too), once each.
    content_npcs: list[ContentNPCData] = []
    # The users the body's @mentions name (quoted ones too), once each. Unknown
    # users are left out; the UI shows those as "@[deleted]".
    content_mentions: list[ContentMentionData] = []
    # The users the body's notes are addressed to (stubs' too), once each. Unknown
    # users are left out; the UI shows those as "[deleted]". The body is already
    # redacted for this viewer; this is only where the names come from.
    note_recipients: list[ContentMentionData] = []
    rolls: list[PostRollData] = []
    draws: list[PostDrawData] = []


class GetPostResponse(PostData):
    datestamp: datetime | None
    is_first_post: bool = False
    # The thread's Discord webhook; only sent to the author of the first post, who
    # can edit it. Null for everyone else.
    discord_webhook: str | None = None
    # The thread's poll, with counts; only sent with the first post to someone who
    # can edit it. Null for everyone else, and when the thread has no poll.
    poll: PollData | None = None
    thread_id: int
    forum_id: int
    page: int


class GetPostsResponse(SchemaBase):
    posts: list[PostData]
    count: int
    page: int


class NewRollOptions(SchemaBase):
    # Each system only reads its own options; the rest are ignored.
    modifier: int = 0  # fate
    roll_type: Literal["standard", "fortune", "closed"] = "standard"  # fengshui
    # tor
    feat_mode: FeatMode = "normal"
    adversary: bool = False
    miserable: bool = False
    weary: bool = False
    target_number: int | None = None
    # pbta
    roll_mode: RollMode = "normal"
    advanced: bool = False


class NewRollInput(SchemaBase):
    type: RollSystem
    roll: str = Field(min_length=1)
    reason: str = filtered_str(pipelines=[strip_whitespace], default="", max_length=100)
    options: NewRollOptions = NewRollOptions()
    hide_reason: bool = False
    hide_dice: bool = False
    hide_result: bool = False


class NewDrawInput(SchemaBase):
    deck_id: int
    count: int = Field(ge=1)
    reason: str = filtered_str(
        pipelines=[strip_whitespace], min_length=1, max_length=100
    )


class RollVisibilityInput(SchemaBase):
    id: int
    hide_reason: bool
    hide_dice: bool
    hide_result: bool


class NewPostInput(SchemaBase):
    thread_id: int
    title: str = required_str("Title", max_length=100)
    body: dict
    posted_as_id: int | None = None
    # One of the character's avatars; null is its primary. Needs posted_as_id.
    posted_avatar_id: int | None = None
    # A quick NPC (a game's players, or anyone outside game forums); can't be
    # combined with posted_as_id.
    posted_npc: PostedNPCInput | None = None
    rolls: list[NewRollInput] = Field(default=[], max_length=MAX_ROLLS_PER_REQUEST)
    draws: list[NewDrawInput] = Field(default=[], max_length=MAX_DRAWS_PER_REQUEST)


class NewPostResponse(SchemaBase):
    id: int


class EditPostInput(SchemaBase):
    title: str = required_str("Title", max_length=100)
    body: dict
    # The character to post as. Absent leaves it alone, null clears it.
    posted_as_id: int | None = None
    # One of the character's avatars. Absent keeps it, unless the character changes
    # (then it resets); null resets it to the character's primary.
    posted_avatar_id: int | None = None
    # A quick NPC to post as (a game's players, or anyone outside game forums).
    # Absent keeps it, null clears it. Can't be combined with a posted_as_id.
    posted_npc: PostedNPCInput | None = None
    # New rolls/draws to attach; existing ones are never touched by an edit.
    rolls: list[NewRollInput] = Field(default=[], max_length=MAX_ROLLS_PER_REQUEST)
    draws: list[NewDrawInput] = Field(default=[], max_length=MAX_DRAWS_PER_REQUEST)
    roll_visibility: list[RollVisibilityInput] = []
    # Changes to the thread's options; only accepted when editing its first post.
    thread_options: ThreadOptionsUpdate | None = None
    # Changes to the thread's poll; only accepted when editing its first post.
    # Absent leaves it alone, null removes it, an object updates or adds it.
    poll: PollInput | None = None
    # Not stored; a minor edit just skips the Discord ping.
    minor_edit: bool = False


class EditPostResponse(SchemaBase):
    id: int
