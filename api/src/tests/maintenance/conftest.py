import contextlib
import logging

import pytest
from sqlalchemy.ext.asyncio import AsyncSession


@pytest.fixture
def session_scope(db_connection, wrap_in_savepoint):
    """Sessions like ``session_manager.session()``'s, but whose commits stay
    inside the test's savepoint."""

    @contextlib.asynccontextmanager
    async def scope():
        session = AsyncSession(
            bind=db_connection,
            autoflush=False,
            expire_on_commit=False,
            join_transaction_mode="create_savepoint",
        )
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise
        finally:
            await session.close()

    return scope


@pytest.fixture
def run_step(session_scope):
    """Run one of a job's steps, which takes a session, in its own."""

    async def _run_step(step):
        async with session_scope() as session:
            return await step(session)

    return _run_step


@pytest.fixture
def maintenance_log(caplog, monkeypatch):
    # Alembic's fileConfig (run by the migrations fixture) disables loggers that
    # already exist.
    for name in ("", ".forum_recount", ".autocomplete_recount"):
        monkeypatch.setattr(
            logging.getLogger(f"app.maintenance{name}"), "disabled", False
        )
    return caplog
