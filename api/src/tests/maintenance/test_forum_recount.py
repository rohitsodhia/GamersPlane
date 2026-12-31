from datetime import UTC, datetime

import pytest
from sqlalchemy import select

from app.maintenance import JobFailed, forum_recount
from app.models import Forum, Post, Thread
from app.repositories.thread_repository import ThreadRepository
from tests.factories import ForumFactory, PostFactory, ThreadFactory

LONG_AGO = datetime(2025, 1, 1, tzinfo=UTC)


class TestForumRecount:
    async def _posts(self, create, thread, published=0, drafts=0, deleted=0):
        for _ in range(published):
            await create(PostFactory, thread=thread)
        for _ in range(drafts):
            await create(PostFactory, thread=thread, state=Post.States.DRAFT)
        for _ in range(deleted):
            await create(PostFactory, thread=thread, deleted=LONG_AGO)

    async def test_corrects_drifted_thread_post_counts(
        self, create, db_session, run_step, monkeypatch
    ):
        monkeypatch.setattr(forum_recount, "BATCH_SIZE", 1)
        forum = await create(ForumFactory, heritage=[])

        async def thread(post_count, **kwargs):
            return await create(
                ThreadFactory,
                forum=forum,
                post_count=post_count,
                updated_at=LONG_AGO,
                **kwargs,
            )

        drifted = await thread(9)
        await self._posts(create, drifted, published=2, drafts=1, deleted=1)
        empty = await thread(3)
        correct = await thread(1)
        await self._posts(create, correct, published=1)
        deleted = await thread(5, deleted=LONG_AGO)

        summary = await run_step(forum_recount.recount_threads)

        assert summary == "2 corrected"
        rows = await db_session.execute(
            select(Thread.id, Thread.post_count, Thread.updated_at).execution_options(
                skip_filter=True
            )
        )
        assert {id: (count, updated) for id, count, updated in rows} == {
            drifted.id: (2, LONG_AGO),
            empty.id: (0, LONG_AGO),
            correct.id: (1, LONG_AGO),
            deleted.id: (5, LONG_AGO),
        }

    async def test_corrects_drifted_forum_counts_from_its_own_threads(
        self, create, db_session, run_step
    ):
        async def forum(thread_count, post_count, **kwargs):
            return await create(
                ForumFactory,
                thread_count=thread_count,
                post_count=post_count,
                updated_at=LONG_AGO,
                **{"heritage": [], **kwargs},
            )

        parent = await forum(9, 9)
        child = await forum(1, 1, parent_id=parent.id, heritage=[parent.id])
        only_posts_wrong = await forum(1, 4)
        empty = await forum(2, 0)

        thread = await create(ThreadFactory, forum=parent)
        await self._posts(create, thread, published=2, drafts=1, deleted=1)
        await create(ThreadFactory, forum=parent)
        deleted_thread = await create(ThreadFactory, forum=parent, deleted=LONG_AGO)
        await self._posts(create, deleted_thread, published=1)
        for other in (child, only_posts_wrong):
            await self._posts(
                create, await create(ThreadFactory, forum=other), published=1
            )

        summary = await run_step(forum_recount.recount_forums)

        assert summary == "3 corrected"
        rows = await db_session.execute(
            select(Forum.id, Forum.thread_count, Forum.post_count, Forum.updated_at)
        )
        assert {row.id: tuple(row[1:]) for row in rows} == {
            parent.id: (2, 2, LONG_AGO),
            child.id: (1, 1, LONG_AGO),
            only_posts_wrong.id: (1, 1, LONG_AGO),
            empty.id: (0, 0, LONG_AGO),
        }

    async def test_recounts_forums_even_if_the_thread_step_fails(
        self, create, session_scope, monkeypatch, maintenance_log
    ):
        await create(ForumFactory, heritage=[], thread_count=3)

        async def fails(repository):
            raise RuntimeError("boom")

        monkeypatch.setattr(ThreadRepository, "find_post_count_drift", fails)

        with pytest.raises(JobFailed) as error:
            await forum_recount.run(session_scope)

        assert str(error.value) == (
            "thread post counts: FAILED, forum counts: 1 corrected"
        )
        assert "boom" in maintenance_log.text
