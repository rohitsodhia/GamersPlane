import re
from typing import Annotated

from fastapi import APIRouter, status
from pydantic import StringConstraints

from app.database import DBSessionDependency
from app.exceptions import ForbiddenException, NotFoundException
from app.forums import schemas
from app.forums.functions import (
    build_forum_tree,
    build_moderated_tree,
    get_forum_or_404,
    get_heritage,
    get_readable_forum,
    filter_readable_forum_ids,
    is_game_root_forum,
    prune_unreadable,
    split_snippet,
)
from app.forums.permissions import ForumPermissions, Verbs, moderated_roots
from app.helpers.decorators import public
from app.helpers.prose import summarize
from app.middleware import Principal
from app.models import Forum, Player
from app.posts.functions import avatar_url, can_post_as
from app.quick_npcs.functions import access_scope, build_game_npcs, build_npc_data
from app.repositories import (
    CharacterRepository,
    DeckRepository,
    ForumRepository,
    ForumSubscriptionRepository,
    GameRepository,
    NPCOwner,
    PlayerRepository,
    PostRepository,
    QuickNPCRepository,
    ReadTrackingRepository,
    ThreadRepository,
)
from app.repositories.forum_repository import PROTECTED_FORUM_IDS, SITE_ROOT_FORUM_ID
from app.repositories.game_repository import GAMES_ROOT_FORUM_ID

forums = APIRouter(prefix="/forums")

SearchText = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)
]


def build_heritage_data(
    heritage_forums: list[Forum], permissions: ForumPermissions
) -> list[schemas.HeritageForumData]:
    return [
        schemas.HeritageForumData(
            id=heritage_forum.id,
            title=heritage_forum.title,
            moderate=permissions.has(heritage_forum, Verbs.FORUM_MODERATE),
        )
        for heritage_forum in heritage_forums
    ]


@forums.get("/moderated", response_model=list[schemas.ModeratedForumData])
async def get_moderated_forums(db_session: DBSessionDependency, principal: Principal):
    """The forums the principal moderates, nested under their ancestors.

    Game forums are only listed for games where the principal moderates one of
    the game's forums directly, so site-wide moderators don't get every game.
    """
    roots = await moderated_roots(db_session, principal)
    if not roots:
        return []

    forum_repository = ForumRepository(db_session, principal=principal)
    subtrees = list(
        await forum_repository.get_subtrees(
            [root.id for root in roots],
            only_game_ids={root.game_id for root in roots if root.game_id is not None},
        )
    )
    permissions = await ForumPermissions.load(db_session, principal, subtrees)
    moderated = [
        forum for forum in subtrees if permissions.has(forum, Verbs.FORUM_MODERATE)
    ]

    heading_ids = {forum_id for forum in moderated for forum_id in forum.heritage} - {
        forum.id for forum in subtrees
    }
    headings = (
        list(await forum_repository.get_multiple(list(heading_ids)))
        if heading_ids
        else []
    )

    return build_moderated_tree(
        [*subtrees, *headings], {forum.id for forum in moderated}
    )


@forums.get("/search", response_model=schemas.SearchPostsResponse)
@public
async def search_posts(
    db_session: DBSessionDependency,
    principal: Principal,
    q: SearchText,
    game_id: int | None = None,
    page: int = 1,
):
    """Full-text search of post titles and text in the forums the principal can
    read (guests: the public ones), best match first, optionally within one
    game's forums. Not limited to recent posts."""
    if page < 1:
        page = 1

    post_repository = PostRepository(db_session, principal=principal)
    # Check access only to the forums that hold a match, not every forum.
    readable_ids = await filter_readable_forum_ids(
        db_session, principal, await post_repository.search_forum_ids(q, game_id)
    )
    found, count, count_capped = await post_repository.search(
        q, readable_ids, game_id=game_id, page=page
    )
    return schemas.SearchPostsResponse(
        results=[
            schemas.PostSearchResultData(
                post_id=result.post_id,
                thread_id=result.thread_id,
                title=result.title,
                published_at=result.published_at,
                author=schemas.AuthorData(
                    id=result.author_id, username=result.author_username
                ),
                forum_id=result.forum_id,
                forum_title=result.forum_title,
                game_id=result.game_id,
                rank=result.rank,
                snippet=split_snippet(result.snippet),
            )
            for result in found
        ],
        count=count,
        count_capped=count_capped,
        page=page,
    )


@forums.get(
    "/{forum_id}/breadcrumbs", response_model=schemas.GetForumBreadcrumbsResponse
)
@public
async def get_forum_breadcrumbs(
    forum_id: int, db_session: DBSessionDependency, principal: Principal
):
    forum_repository = ForumRepository(db_session, principal=principal)
    forum = await get_forum_or_404(forum_repository, forum_id)
    heritage_forums = await get_heritage(forum_repository, forum.heritage)
    permissions = await ForumPermissions.load(
        db_session, principal, [forum, *heritage_forums]
    )
    if not permissions.has(forum, Verbs.FORUM_READ):
        raise NotFoundException("Forum not found")

    return schemas.GetForumBreadcrumbsResponse(
        id=forum.id,
        title=forum.title,
        game_id=forum.game_id,
        heritage=build_heritage_data(heritage_forums, permissions),
    )


@forums.get("/{forum_id}/decks", response_model=schemas.GetForumDecksResponse)
async def get_forum_decks(
    forum_id: int, db_session: DBSessionDependency, principal: Principal
):
    """The decks the principal could draw from when posting in this forum: all
    of the game's decks for its GM, else those that list them. Empty outside
    game forums or without ``forum_add_draws``."""
    forum, permissions = await get_readable_forum(db_session, principal, forum_id)
    if forum.game_id is None or not permissions.has(forum, Verbs.FORUM_ADD_DRAWS):
        return schemas.GetForumDecksResponse(decks=[])

    is_gm = await PlayerRepository(db_session, principal=principal).is_gm(
        forum.game_id, principal.id
    )
    decks = await DeckRepository(db_session, principal=principal).get_all_for_game(
        forum.game_id
    )
    return schemas.GetForumDecksResponse(
        decks=[
            schemas.DrawableDeck(
                id=deck.id,
                label=deck.label,
                type=deck.type_id,
                remaining=len(deck.order) - deck.position,
            )
            for deck in decks
            if is_gm or any(p.user_id == principal.id for p in deck.permissions)
        ]
    )


@forums.get("/{forum_id}/characters", response_model=schemas.GetForumCharactersResponse)
async def get_forum_characters(
    forum_id: int,
    db_session: DBSessionDependency,
    principal: Principal,
    thread_id: int | None = None,
):
    """The characters the principal could post as in this forum: their own
    approved, named ones in its game, plus everyone's for the game's GM. No
    characters outside game forums; nothing at all without the right to post.

    ``npcs`` are the quick NPCs they could post as: the game's, for its accepted
    players, or in a forum outside any game their own. ``default_id`` and
    ``default_npc_id`` are the ones they last used in ``thread_id``, if still on
    offer; outside game forums there's no default.
    """
    forum, permissions = await get_readable_forum(db_session, principal, forum_id)
    if not (
        permissions.has(forum, Verbs.FORUM_MODERATE)
        or permissions.has(forum, Verbs.FORUM_WRITE)
    ):
        return schemas.GetForumCharactersResponse(characters=[], game_id=forum.game_id)

    npc_repository = QuickNPCRepository(db_session, principal=principal)
    if forum.game_id is None:
        # Posting as an NPC outside games is a one-off, so the default is always
        # the user themselves, never their last NPC.
        npcs = await npc_repository.get_npcs(NPCOwner.user(principal.id))
        return schemas.GetForumCharactersResponse(
            characters=[],
            npcs=[build_npc_data(npc, principal) for npc in npcs],
            can_manage_npcs=True,
        )

    post_repository = PostRepository(db_session, principal=principal)
    last = None
    if thread_id is not None:
        thread = await ThreadRepository(db_session, principal=principal).get(thread_id)
        if thread is not None and thread.forum_id == forum.id:
            last = await post_repository.get_latest_by_author(thread.id, principal.id)

    player = await PlayerRepository(db_session, principal=principal).get_player(
        forum.game_id, principal.id
    )
    is_gm = player is not None and player.is_gm
    is_member = player is not None and player.state is Player.States.ACCEPTED
    # Quick NPCs can only be made while the game is still active.
    game = (
        await GameRepository(db_session, principal=principal).get(forum.game_id)
        if is_member
        else None
    )
    can_manage_npcs = game is not None and not game.retired
    candidates = await CharacterRepository(
        db_session, principal=principal
    ).get_approved_in_game(forum.game_id)
    options = sorted(
        (c for c in candidates if can_post_as(c, forum, principal, is_gm)),
        key=lambda c: (c.user_id != principal.id, c.name.strip().casefold(), c.id),
    )

    last_posts = await post_repository.get_last_posts_as(
        forum.game_id, principal.id, [c.id for c in options]
    )

    npcs = (
        await npc_repository.get_npcs(
            NPCOwner.game(forum.game_id), access_scope(game, principal)
        )
        if is_member
        else []
    )
    npc_data = (
        await build_game_npcs(npc_repository, game, principal, is_gm, npcs)
        if is_member
        else []
    )

    default_id = None
    default_avatar_id = None
    default_npc_id = None
    if last is not None:
        if any(n.id == last.posted_npc_id for n in npcs):
            default_npc_id = last.posted_npc_id
        chosen = next((c for c in options if c.id == last.posted_as_id), None)
        if chosen is not None:
            default_id = chosen.id
            if any(a.id == last.posted_avatar_id for a in chosen.avatars):
                default_avatar_id = last.posted_avatar_id

    return schemas.GetForumCharactersResponse(
        characters=[
            schemas.PostAsCharacter(
                id=character.id,
                name=character.name.strip(),
                type=character.type,
                owner=schemas.PostAsOwner(
                    id=character.user.id, username=character.user.username
                ),
                avatars=[
                    schemas.PostAsAvatar(
                        id=avatar.id,
                        url=avatar_url(avatar),
                        is_primary=avatar.is_primary,
                    )
                    for avatar in sorted(
                        character.avatars, key=lambda a: (not a.is_primary, a.id)
                    )
                ],
                last_used_at=last_posts[character.id].published_at
                if character.id in last_posts
                else None,
            )
            for character in options
        ],
        default_id=default_id,
        default_avatar_id=default_avatar_id,
        npcs=npc_data,
        default_npc_id=default_npc_id,
        game_id=forum.game_id,
        can_manage_npcs=can_manage_npcs,
    )


SITE_ROOT_SUMMARY = (
    "Gamers' Plane community forums: general RPG discussion, site news, and "
    "public play-by-post games."
)
LINE_BREAK_PATTERN = re.compile(r"<br\s*/?>", re.IGNORECASE)
TAG_PATTERN = re.compile(r"<[^>]*>")


def _forum_summary(forum: Forum) -> str:
    if forum.id == SITE_ROOT_FORUM_ID:
        return SITE_ROOT_SUMMARY
    text = TAG_PATTERN.sub("", LINE_BREAK_PATTERN.sub(" ", forum.description or ""))
    return summarize(text) or f"{forum.title}: a forum on Gamers' Plane."


@forums.get("/{forum_id}")
@public
async def get_forum(
    forum_id: int, db_session: DBSessionDependency, principal: Principal
):
    forum_repository = ForumRepository(db_session, principal=principal)
    forum = await get_forum_or_404(forum_repository, forum_id)

    heritage_forums = await get_heritage(forum_repository, forum.heritage)

    # The games forum holds every game's forum; listing it (or the index above
    # it) shows only the games the user plays in or has favorited.
    only_game_ids = None
    if forum_id in (0, GAMES_ROOT_FORUM_ID):
        only_game_ids = (
            await GameRepository(
                db_session, principal=principal
            ).get_forum_listed_game_ids(principal.id)
            if principal
            else set()
        )
    descendants = list(
        await forum_repository.get_descendants(forum_id, only_game_ids=only_game_ids)
    )

    permissions = await ForumPermissions.load(
        db_session, principal, [forum, *descendants, *heritage_forums]
    )
    readable_ids = {
        candidate.id
        for candidate in descendants
        if permissions.has(candidate, Verbs.FORUM_READ)
    }
    descendants = prune_unreadable(descendants, forum_id, readable_ids)
    forum_permissions = permissions.allowed(forum)
    if Verbs.FORUM_READ not in forum_permissions and not descendants:
        raise NotFoundException("Forum not found")

    thread_repository = ThreadRepository(db_session, principal=principal)
    last_posts_by_forum_id = await thread_repository.get_last_posts_by_forum_ids(
        list(readable_ids)
    )

    # The forum itself joins the set only when readable, so a heading forum
    # never reports threads the principal can't see.
    unread_ids: set[int] = set()
    if principal:
        unread_candidates = set(readable_ids)
        if Verbs.FORUM_READ in forum_permissions:
            unread_candidates.add(forum.id)
        unread_ids = await ReadTrackingRepository(
            db_session, principal=principal
        ).unread_forum_ids(unread_candidates)

    children_forums_data = build_forum_tree(
        descendants, forum_id, last_posts_by_forum_id, readable_ids, unread_ids
    )

    return schemas.GetForum(
        id=forum.id,
        title=forum.title,
        description=forum.description,
        summary=_forum_summary(forum),
        forum_type=forum.forum_type,
        parent_id=forum.parent_id,
        heritage=build_heritage_data(heritage_forums, permissions),
        order=forum.order,
        game_id=forum.game_id,
        thread_count=forum.thread_count if Verbs.FORUM_READ in forum_permissions else 0,
        has_unread=forum.id in unread_ids,
        subscribed=principal is not None
        and await ForumSubscriptionRepository(db_session).is_subscribed(
            principal.id, forum_id=forum.id
        ),
        permissions=sorted(verb.value for verb in forum_permissions),
        children=children_forums_data,
    )


@forums.put("/{forum_id}/subscription", status_code=status.HTTP_204_NO_CONTENT)
async def subscribe_to_forum(
    forum_id: int, db_session: DBSessionDependency, principal: Principal
):
    """Subscribe to email notices for the forum's own threads (not its subforums'),
    as set by the profile's forum subscription type. Idempotent."""
    forum, _ = await get_readable_forum(db_session, principal, forum_id)
    await ForumSubscriptionRepository(db_session).add(principal.id, forum_id=forum.id)


@forums.delete("/{forum_id}/subscription", status_code=status.HTTP_204_NO_CONTENT)
async def unsubscribe_from_forum(
    forum_id: int, db_session: DBSessionDependency, principal: Principal
):
    """Idempotent. Needs no read access, so someone who lost access can still
    drop the subscription."""
    await ForumSubscriptionRepository(db_session).remove(
        principal.id, forum_id=forum_id
    )


@forums.post("/{forum_id}/mark-read", status_code=status.HTTP_204_NO_CONTENT)
async def mark_forum_read(
    forum_id: int, db_session: DBSessionDependency, principal: Principal
):
    """Mark the forum and everything under it read. Visible on the same terms
    as ``get_forum``: the forum is readable, or leads to a readable subforum
    (so "mark all read" works from the index, forum 0)."""
    forum_repository = ForumRepository(db_session, principal=principal)
    forum = await get_forum_or_404(forum_repository, forum_id)
    descendants = list(await forum_repository.get_descendants(forum_id))
    permissions = await ForumPermissions.load(
        db_session, principal, [forum, *descendants]
    )
    if not permissions.has(forum, Verbs.FORUM_READ) and not any(
        permissions.has(descendant, Verbs.FORUM_READ) for descendant in descendants
    ):
        raise NotFoundException("Forum not found")

    await ReadTrackingRepository(db_session, principal=principal).mark_forum_read(forum)


@forums.patch("/{forum_id}", status_code=status.HTTP_204_NO_CONTENT)
async def update_forum(
    forum_id: int,
    data: schemas.UpdateForumInput,
    db_session: DBSessionDependency,
    principal: Principal,
):
    forum_repository = ForumRepository(db_session, principal=principal)
    forum = await get_forum_or_404(forum_repository, forum_id)
    await ForumPermissions.require_moderate(db_session, principal, forum)

    if forum.id == SITE_ROOT_FORUM_ID:
        raise ForbiddenException("The forum index can't be edited")
    if is_game_root_forum(forum):
        raise ForbiddenException("A game's forum follows the game's details")
    if (
        data.title is not None
        and data.title != forum.title
        and forum.id in PROTECTED_FORUM_IDS
    ):
        raise ForbiddenException("This forum can't be renamed")

    await forum_repository.update(forum, title=data.title, description=data.description)


@forums.post("/{forum_id}/subforums", response_model=schemas.ForumIdResponse)
async def create_subforum(
    forum_id: int,
    data: schemas.CreateSubforumInput,
    db_session: DBSessionDependency,
    principal: Principal,
):
    forum_repository = ForumRepository(db_session, principal=principal)
    parent = await get_forum_or_404(forum_repository, forum_id)
    await ForumPermissions.require_moderate(db_session, principal, parent)

    forum = await forum_repository.add(
        title=data.title,
        description=data.description or None,
        forum_type=data.forum_type,
        parent_id=parent.id,
        game_id=parent.game_id,
    )
    return schemas.ForumIdResponse(id=forum.id)


@forums.put("/{forum_id}/subforums/order", status_code=status.HTTP_204_NO_CONTENT)
async def reorder_subforums(
    forum_id: int,
    data: schemas.ReorderSubforumsInput,
    db_session: DBSessionDependency,
    principal: Principal,
):
    forum_repository = ForumRepository(db_session, principal=principal)
    parent = await get_forum_or_404(forum_repository, forum_id)
    await ForumPermissions.require_moderate(db_session, principal, parent)

    await forum_repository.reorder_children(parent.id, data.forum_ids)


@forums.delete("/{forum_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_forum(
    forum_id: int, db_session: DBSessionDependency, principal: Principal
):
    """Deleting a forum is managing its parent's subforums, so it takes
    moderation of the parent."""
    forum_repository = ForumRepository(db_session, principal=principal)
    forum = await get_forum_or_404(forum_repository, forum_id)
    if forum.id in PROTECTED_FORUM_IDS:
        raise ForbiddenException("This forum can't be deleted")
    parent = await get_forum_or_404(forum_repository, forum.parent_id)
    await ForumPermissions.require_moderate(db_session, principal, parent)
    if is_game_root_forum(forum):
        raise ForbiddenException("A game's forum is deleted with the game")

    await forum_repository.delete(forum)
