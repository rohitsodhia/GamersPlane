from fastapi import APIRouter, BackgroundTasks, Query, status

from app.configs import configs
from app.database import DBSessionDependency
from app.exceptions import ForbiddenException, NotFoundException, ValidationError
from app.events.functions import sync_post_mentions
from app.forum_subscriptions.functions import Trigger, queue_subscription_emails
from app.forums.functions import get_readable_forum
from app.forums.permissions import Verbs
from app.helpers.decorators import public
from app.helpers.prose import mentioned_user_ids, prose_to_text, summarize
from app.middleware import Principal
from app.models import Post
from app.posts.attachments import plan_attachments, save_attachments
from app.posts.functions import (
    build_post_body_views,
    build_posted_as,
    build_posted_npc,
    check_post_change,
    validate_content_mentions,
    validate_content_notes,
    validate_content_npcs,
    validate_poster,
    viewer_sees_all_notes,
)
from app.posts.schemas import AuthorData, PostData
from app.repositories import (
    EventRepository,
    ForumSubscriptionRepository,
    PollRepository,
    PostRepository,
    QuickNPCRepository,
    ReadTrackingRepository,
    ThreadRepository,
    UserRepository,
)
from app.threads import schemas
from app.threads.discord import queue_post_webhook
from app.threads.functions import (
    build_post_data,
    check_thread_options,
    get_readable_thread,
    list_recent_threads,
    merge_thread_options,
)
from app.threads.poll_functions import (
    build_poll_data,
    check_poll_input,
    require_add_poll,
)
from app.threads.poll_schemas import PollData, VoteInput

threads = APIRouter(prefix="/threads")

ANNOUNCEMENTS_FORUM_ID = 3


@threads.get("", response_model=schemas.GetThreadsResponse)
@public
async def get_threads(
    db_session: DBSessionDependency, principal: Principal, forum_id: int, page: int = 1
):
    if page < 1:
        page = 1

    await get_readable_forum(db_session, principal, forum_id)

    thread_repository = ThreadRepository(db_session, principal=principal)
    threads = list(await thread_repository.get_all(forum_id, page=page) or [])

    unread_ids = (
        await ReadTrackingRepository(db_session, principal=principal).unread_thread_ids(
            threads
        )
        if principal
        else set()
    )

    threads_data = []
    for thread in threads:
        assert thread.first_post is not None
        assert thread.last_post is not None
        threads_data.append(
            schemas.ThreadData(
                id=thread.id,
                first_post=build_post_data(thread.first_post),
                last_post=build_post_data(thread.last_post),
                options=schemas.ThreadOptionsData.model_validate(thread.options),
                post_count=thread.post_count,
                has_unread=thread.id in unread_ids,
            )
        )

    return schemas.GetThreadsResponse(
        threads=threads_data,
        count=await thread_repository.count_by_forum(forum_id),
        page=page,
    )


@threads.get("/search", response_model=schemas.GetThreadListingResponse)
@public
async def search_threads(
    db_session: DBSessionDependency,
    principal: Principal,
    scope: schemas.ThreadListScope,
    page: int = 1,
    limit: int | None = Query(None, ge=1, le=configs.PAGINATE_PER_PAGE),
):
    """Threads from the past week across forums, by ``scope`` (see
    ``ThreadListScope``). Public, but the ``unread`` scope needs a login.
    ``limit`` asks for fewer than a full page of threads."""
    if page < 1:
        page = 1

    return await list_recent_threads(db_session, principal, scope, page, limit)


@threads.get("/announcement", response_model=schemas.AnnouncementResponse)
async def get_announcement(db_session: DBSessionDependency, principal: Principal):
    """A random sticky thread of the announcements forum, else its newest thread,
    with its first post. 404 when the forum has no threads."""
    forum, permissions = await get_readable_forum(
        db_session, principal, ANNOUNCEMENTS_FORUM_ID
    )
    thread = await ThreadRepository(db_session, principal=principal).get_featured(
        forum.id
    )
    if thread is None:
        raise NotFoundException("No announcement")
    # Reloaded for the author's avatar and the posted-as character's avatars.
    post = await PostRepository(db_session, principal=principal).get(
        thread.first_post_id
    )
    assert post is not None and post.published_at is not None

    view = (
        await build_post_body_views(
            db_session,
            principal,
            [post],
            await viewer_sees_all_notes(db_session, principal, forum, permissions),
        )
    )[post.id]
    return schemas.AnnouncementResponse(
        id=thread.id,
        title=post.title,
        post=PostData(
            id=post.id,
            title=post.title,
            datestamp=post.published_at,
            author=AuthorData(
                id=post.author.id,
                username=post.author.username,
                avatar=post.author.avatar_url,
                last_activity=post.author.last_activity,
            ),
            # Not a game forum, so no viewer is a game's GM here.
            posted_as=build_posted_as(post, principal, None),
            posted_npc=build_posted_npc(post),
            body=view.body,
            content_npcs=view.content_npcs,
            content_mentions=view.content_mentions,
            note_recipients=view.note_recipients,
        ),
    )


@threads.get("/{thread_id}", response_model=schemas.GetThreadResponse)
@public
async def get_thread(
    db_session: DBSessionDependency, principal: Principal, thread_id: int
):
    thread, permissions = await get_readable_thread(db_session, principal, thread_id)
    assert thread.first_post is not None

    assert thread.last_post is not None
    post_repository = PostRepository(db_session, principal=principal)
    last_page = await post_repository.get_page_number(thread.last_post)

    first_unread_post = None
    first_unread_page = None
    if principal:
        read_point = await ReadTrackingRepository(
            db_session, principal=principal
        ).thread_read_point(thread)
        first_unread_post = await post_repository.get_first_published_after(
            thread.id, read_point
        )
        if first_unread_post:
            first_unread_page = await post_repository.get_page_number(first_unread_post)

    poll = await build_poll_data(
        PollRepository(db_session, principal=principal), thread, permissions, principal
    )

    mention_names = await UserRepository(db_session).get_usernames(
        mentioned_user_ids(thread.first_post.body)
    )
    return schemas.GetThreadResponse(
        id=thread.id,
        forum_id=thread.forum_id,
        title=thread.first_post.title,
        summary=summarize(
            prose_to_text(
                thread.first_post.body,
                user_names=mention_names,
                spoiler_placeholder="[spoiler]",
            )
        )
        or f"A thread in {thread.forum.title} on Gamers' Plane.",
        options=schemas.ThreadOptionsData.model_validate(thread.options),
        first_post_id=thread.first_post.id,
        first_unread_post_id=first_unread_post.id if first_unread_post else None,
        first_unread_page=first_unread_page,
        last_post_id=thread.last_post.id,
        last_page=last_page,
        subscribed=principal is not None
        and await ForumSubscriptionRepository(db_session).is_subscribed(
            principal.id, thread_id=thread.id
        ),
        permissions=sorted(verb.value for verb in permissions.allowed(thread.forum)),
        sees_all_notes=await viewer_sees_all_notes(
            db_session, principal, thread.forum, permissions
        ),
        poll=poll,
    )


@threads.post("", response_model=schemas.NewThreadResponse)
async def create_thread(
    background_tasks: BackgroundTasks,
    db_session: DBSessionDependency,
    principal: Principal,
    thread_data: schemas.NewThreadInput,
):
    forum, permissions = await get_readable_forum(
        db_session, principal, thread_data.forum_id
    )
    if not permissions.has(forum, Verbs.FORUM_CREATE_THREAD):
        raise ForbiddenException("You can't create threads in this forum")
    check_thread_options(permissions, forum, thread_data.options)
    if thread_data.poll is not None:
        require_add_poll(permissions, forum)
        await check_poll_input(
            PollRepository(db_session, principal=principal), None, thread_data.poll
        )
    _, npc = await validate_poster(
        db_session,
        principal,
        forum,
        thread_data.posted_as_id,
        thread_data.posted_avatar_id,
        thread_data.posted_npc,
    )
    await validate_content_npcs(db_session, principal, forum, thread_data.body)
    await validate_content_mentions(db_session, thread_data.body)
    await validate_content_notes(db_session, thread_data.body)
    attachments = await plan_attachments(
        db_session,
        principal,
        forum,
        permissions,
        thread_data.options,
        thread_data.rolls,
        thread_data.draws,
    )

    thread_repository = ThreadRepository(db_session, principal=principal)
    thread = await thread_repository.create(
        thread_data.forum_id,
        thread_data.options,
    )

    post_repository = PostRepository(db_session, principal=principal)
    post = await post_repository.create(
        thread.id,
        principal.id,
        thread_data.title,
        thread_data.body,
        state=Post.States.PUBLISHED,
        posted_as_id=thread_data.posted_as_id,
        posted_avatar_id=thread_data.posted_avatar_id,
        posted_npc=npc,
    )
    if npc is not None:
        await QuickNPCRepository(db_session, principal=principal).mark_used(npc)
    await save_attachments(db_session, principal, post, attachments)
    await thread_repository.attach_new_post(thread, post)
    await sync_post_mentions(db_session, post, thread, forum)
    if thread_data.poll is not None:
        await PollRepository(db_session, principal=principal).create(
            thread.id, thread_data.poll
        )
    assert post.published_at is not None
    await ReadTrackingRepository(db_session, principal=principal).mark_viewed(
        thread, post.published_at
    )
    await queue_post_webhook(
        background_tasks,
        post_repository,
        thread.options.discord_webhook,
        post,
        principal,
    )
    await queue_subscription_emails(
        background_tasks, db_session, thread, post, principal, Trigger.NEW_THREAD
    )

    return schemas.NewThreadResponse(id=thread.id)


@threads.patch("/{thread_id}", response_model=schemas.ThreadOptionsData)
async def update_thread(
    db_session: DBSessionDependency,
    principal: Principal,
    thread_id: int,
    data: schemas.UpdateThreadInput,
):
    """Change a thread's options. Only the thread's author (while it is unlocked)
    or a moderator may, and each option needs its own verb."""
    thread, permissions = await get_readable_thread(db_session, principal, thread_id)
    assert thread.first_post is not None
    check_post_change(permissions, thread.first_post, principal, Verbs.FORUM_EDIT)

    options = merge_thread_options(
        permissions, thread.forum, thread.options, data.options
    )
    await ThreadRepository(db_session, principal=principal).update_options(
        thread, options
    )
    return schemas.ThreadOptionsData.model_validate(options)


@threads.put("/{thread_id}/subscription", status_code=status.HTTP_204_NO_CONTENT)
async def subscribe_to_thread(
    db_session: DBSessionDependency, principal: Principal, thread_id: int
):
    """Subscribe to email notices for the thread, as set by the profile's forum
    subscription type. Idempotent."""
    thread, _ = await get_readable_thread(db_session, principal, thread_id)
    await ForumSubscriptionRepository(db_session).add(principal.id, thread_id=thread.id)


@threads.delete("/{thread_id}/subscription", status_code=status.HTTP_204_NO_CONTENT)
async def unsubscribe_from_thread(
    db_session: DBSessionDependency, principal: Principal, thread_id: int
):
    """Idempotent. Needs no read access, so someone who lost access can still
    drop the subscription."""
    await ForumSubscriptionRepository(db_session).remove(
        principal.id, thread_id=thread_id
    )


@threads.post("/{thread_id}/read", status_code=status.HTTP_204_NO_CONTENT)
async def mark_thread_viewed(
    db_session: DBSessionDependency,
    principal: Principal,
    thread_id: int,
    data: schemas.MarkThreadViewedInput,
):
    """Record that the principal has seen the thread up to the given post, and
    dismiss their mentions in the posts that loaded on the page (``post_ids``)."""
    thread, _ = await get_readable_thread(db_session, principal, thread_id)
    post = await PostRepository(db_session, principal=principal).get(data.post_id)
    if (
        post is None
        or post.thread_id != thread.id
        or post.state != Post.States.PUBLISHED
        or post.published_at is None
    ):
        raise NotFoundException("Post not found")

    await ReadTrackingRepository(db_session, principal=principal).mark_viewed(
        thread, post.published_at
    )
    await EventRepository(db_session).dismiss_for_posts(
        principal.id, thread.id, data.post_ids
    )


@threads.post("/{thread_id}/mark-read", status_code=status.HTTP_204_NO_CONTENT)
async def mark_thread_read(
    db_session: DBSessionDependency, principal: Principal, thread_id: int
):
    thread, _ = await get_readable_thread(db_session, principal, thread_id)
    await ReadTrackingRepository(db_session, principal=principal).mark_thread_read(
        thread
    )


@threads.post("/{thread_id}/mark-unread", status_code=status.HTTP_204_NO_CONTENT)
async def mark_thread_unread(
    db_session: DBSessionDependency, principal: Principal, thread_id: int
):
    thread, _ = await get_readable_thread(db_session, principal, thread_id)
    await ReadTrackingRepository(db_session, principal=principal).mark_thread_unread(
        thread
    )


@threads.put("/{thread_id}/poll/vote", response_model=PollData)
async def vote_in_poll(
    db_session: DBSessionDependency,
    principal: Principal,
    thread_id: int,
    data: VoteInput,
):
    """Set the principal's votes in the thread's poll, replacing any they had.

    Nobody votes in a locked thread, moderators included.
    """
    thread, permissions = await get_readable_thread(db_session, principal, thread_id)
    poll_repository = PollRepository(db_session, principal=principal)
    poll = await poll_repository.get(thread.id)
    if poll is None:
        raise NotFoundException("Poll not found")

    if thread.options.locked:
        raise ForbiddenException("Thread is locked")
    if not permissions.has(thread.forum, Verbs.FORUM_WRITE):
        raise ForbiddenException("You can't vote in this forum")
    previous_votes = await poll_repository.user_votes(thread.id, principal.id)
    if previous_votes and not poll.allow_revoting:
        raise ForbiddenException("You have already voted in this poll")

    option_ids = data.option_ids
    if not option_ids:
        raise ValidationError("Choose at least one option")
    if len(option_ids) > poll.options_per_user:
        raise ValidationError(f"You can choose at most {poll.options_per_user} options")
    if len(set(option_ids)) != len(option_ids):
        raise ValidationError("An option can only be chosen once")
    valid_ids = {option.id for option in await poll_repository.get_options(thread.id)}
    if not set(option_ids) <= valid_ids:
        raise ValidationError("An option isn't part of this poll")

    await poll_repository.replace_votes(thread.id, principal.id, option_ids)
    poll_data = await build_poll_data(poll_repository, thread, permissions, principal)
    assert poll_data is not None
    return poll_data
