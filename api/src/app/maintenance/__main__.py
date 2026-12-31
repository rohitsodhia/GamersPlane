"""Run from ``api/src``:

    python -m app.maintenance [job ...]

With no job named, every job runs.
"""

import argparse
import asyncio
import logging
import sys
from collections.abc import Collection
from datetime import UTC, datetime

from app.database import init_session_manager, session_manager
from app.maintenance import (
    JobFailed,
    SessionScope,
    autocomplete_recount,
    forum_recount,
)

# Not `__name__`, which is "__main__" when run.
logger = logging.getLogger("app.maintenance")

# In the order they run.
JOBS = {
    "forum_recount": forum_recount.run,
    "autocomplete_recount": autocomplete_recount.run,
}


def parse_args(argv: list[str]) -> list[str]:
    parser = argparse.ArgumentParser(prog="python -m app.maintenance")
    parser.add_argument("jobs", nargs="*", choices=list(JOBS), help="default: all")
    return parser.parse_args(argv).jobs


async def run(session_scope: SessionScope, names: Collection[str] = ()) -> int:
    """Run the named jobs (all if none), printing a line for each. Returns the
    exit status: 1 if any job failed."""
    status = 0
    for name, job in JOBS.items():
        if names and name not in names:
            continue
        try:
            summary = await job(session_scope)
        except JobFailed as error:
            summary = str(error)
            status = 1
        except Exception:
            logger.exception("%s failed", name)
            summary = "FAILED"
            status = 1
        print(f"{datetime.now(UTC):%Y-%m-%d %H:%M:%S} UTC {name}: {summary}")
    return status


async def main(names: list[str]) -> int:
    logging.basicConfig(format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    init_session_manager()
    try:
        return await run(session_manager.session, names)
    finally:
        await session_manager.close()


if __name__ == "__main__":
    sys.exit(asyncio.run(main(parse_args(sys.argv[1:]))))
