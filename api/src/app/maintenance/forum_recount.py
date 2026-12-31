"""Repairs the stored thread and forum counts. Commits in batches, so row locks
are held briefly."""

import logging
from itertools import batched

from sqlalchemy.ext.asyncio import AsyncSession

from app.maintenance import JobFailed, SessionScope
from app.repositories.thread_repository import ThreadRepository

logger = logging.getLogger("app.maintenance.forum_recount")

BATCH_SIZE = 500


async def recount_threads(db_session: AsyncSession) -> str:
    repository = ThreadRepository(db_session, principal=None)
    corrected = 0
    for ids in batched(await repository.find_post_count_drift(), BATCH_SIZE):
        corrected += await repository.recount_post_counts(list(ids))
        await db_session.commit()
    return f"{corrected} corrected"


async def recount_forums(db_session: AsyncSession) -> str:
    repository = ThreadRepository(db_session, principal=None)
    corrected = 0
    for ids in batched(await repository.find_forum_count_drift(), BATCH_SIZE):
        corrected += await repository.recount_forum_counts(list(ids))
        await db_session.commit()
    return f"{corrected} corrected"


async def run(session_scope: SessionScope) -> str:
    results = []
    failed = False
    # Forum counts come from the posts, not from the thread counts, so a failure
    # in the first step doesn't stop the second.
    for label, step in (
        ("thread post counts", recount_threads),
        ("forum counts", recount_forums),
    ):
        try:
            async with session_scope() as db_session:
                result = await step(db_session)
        except Exception:
            logger.exception("Recounting %s failed", label)
            result = "FAILED"
            failed = True
        results.append(f"{label}: {result}")

    summary = ", ".join(results)
    if failed:
        raise JobFailed(summary)
    return summary
