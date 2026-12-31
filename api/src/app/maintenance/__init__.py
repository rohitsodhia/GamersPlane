"""Maintenance jobs, run by ``python -m app.maintenance`` (see ``__main__``).

Each job module has an ``async def run(session_scope) -> str`` that opens its own
sessions and returns its summary, raising if it failed.
"""

from collections.abc import Callable
from contextlib import AbstractAsyncContextManager

from sqlalchemy.ext.asyncio import AsyncSession

SessionScope = Callable[[], AbstractAsyncContextManager[AsyncSession]]


class JobFailed(Exception):
    """A job that partly failed and has already logged why. Its message is the
    job's summary."""
