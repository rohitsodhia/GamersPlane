from __future__ import annotations

from enum import StrEnum

from pydantic import Field, field_validator

from app.configs import configs
from app.quick_npcs.schemas import PostedNPCInput
from app.models import Thread
from app.posts.schemas import (
    MAX_DRAWS_PER_REQUEST,
    MAX_ROLLS_PER_REQUEST,
    NewDrawInput,
    NewRollInput,
)
from app.posts.schemas import PostData as PostsPostData
from app.schema_base import SchemaBase, required_str
from app.threads.option_schemas import ThreadOptionsUpdate, clean_discord_webhook
from app.threads.poll_schemas import PollData, PollInput


class AuthorData(SchemaBase):
    id: int
    username: str


class PostData(SchemaBase):
    id: int
    title: str
    datestamp: str
    author: AuthorData


class ThreadOptionsData(SchemaBase):
    """The thread options anyone who can read the thread may see.

    Leaves out ``discord_webhook``: the URL is a secret, as anyone holding it can
    post to the channel.
    """

    sticky: bool
    locked: bool
    allow_public_posting: bool
    allow_rolls: bool
    allow_draws: bool


class ThreadOptionsInput(Thread.Options):
    """``Thread.Options`` as submitted for a new thread.

    The webhook is only checked here, not on ``Thread.Options``, as that is
    re-validated on every load of stored data, which may hold older bad values.
    """

    @field_validator("discord_webhook")
    @classmethod
    def validate_discord_webhook(cls, value: str | None) -> str | None:
        return clean_discord_webhook(value)


class ThreadData(SchemaBase):
    id: int
    first_post: PostData
    last_post: PostData
    options: ThreadOptionsData
    post_count: int
    # Whether the principal has unread posts here. Always false for guests.
    has_unread: bool


class GetThreadsResponse(SchemaBase):
    threads: list[ThreadData]
    count: int
    page: int


class ThreadListScope(StrEnum):
    # Last post in the past week, in forums the principal can read...
    LATEST = "latest"
    # ...only in game forums...
    LATEST_GAME = "latest_game"
    # ...only in game forums that guests can read (public games)...
    LATEST_PUBLIC = "latest_public"
    # ...or only threads with posts the principal hasn't read (login required).
    UNREAD = "unread"


class ListingForumRef(SchemaBase):
    id: int
    title: str


class ThreadListingForum(SchemaBase):
    id: int
    title: str
    game_id: int | None
    # The forum's ancestors, outermost first, without the site root.
    heritage: list[ListingForumRef]


class ThreadListingData(ThreadData):
    """A thread in a cross-forum listing, so it says which forum it is in."""

    forum: ThreadListingForum


class GetThreadListingResponse(SchemaBase):
    threads: list[ThreadListingData]
    count: int
    page: int


class AnnouncementResponse(SchemaBase):
    id: int
    title: str
    # The thread's first post, as the posts endpoints send it (no rolls or draws).
    post: PostsPostData


class GetThreadResponse(SchemaBase):
    id: int
    forum_id: int
    title: str
    # Plain text of the first post for a meta description; spoilers are hidden.
    summary: str
    options: ThreadOptionsData
    first_post_id: int
    # The earliest post the principal hasn't read and the page it's on; both
    # null for guests and when the thread is fully read.
    first_unread_post_id: int | None
    first_unread_page: int | None
    # The newest published post and its page, for jumping to the end of a
    # thread with nothing unread.
    last_post_id: int
    last_page: int
    # The principal subscribes to this thread itself (false for guests).
    subscribed: bool = False
    # The principal's verbs on the thread's forum.
    permissions: list[str]
    # The principal reads every note in the thread (a moderator or the game's GM),
    # so quoting a post keeps them all.
    sees_all_notes: bool = False
    poll: PollData | None = None


class MarkThreadViewedInput(SchemaBase):
    # The last post shown on the page the principal just viewed.
    post_id: int
    # Every post that loaded on that page; mentions of the principal in these are
    # dismissed. Ids that aren't published posts of the thread are ignored.
    post_ids: list[int] = Field(default=[], max_length=configs.PAGINATE_PER_PAGE)


class NewThreadInput(SchemaBase):
    forum_id: int
    title: str = required_str("Title", max_length=100)
    body: dict
    posted_as_id: int | None = None
    posted_avatar_id: int | None = None
    # A quick NPC (a game's players, or anyone outside game forums); can't be
    # combined with posted_as_id.
    posted_npc: PostedNPCInput | None = None
    options: ThreadOptionsInput = ThreadOptionsInput()
    rolls: list[NewRollInput] = Field(default=[], max_length=MAX_ROLLS_PER_REQUEST)
    draws: list[NewDrawInput] = Field(default=[], max_length=MAX_DRAWS_PER_REQUEST)
    poll: PollInput | None = None


class UpdateThreadInput(SchemaBase):
    options: ThreadOptionsUpdate


class NewThreadResponse(SchemaBase):
    id: int
