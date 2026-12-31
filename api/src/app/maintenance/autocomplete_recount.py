"""Repairs the autocomplete term use counts, and removes pending terms no
character uses. Commits in batches, so row locks are held briefly."""

import logging
from itertools import batched

from sqlalchemy.ext.asyncio import AsyncSession

from app.autocomplete.terms import collect_terms, has_autocomplete_fields
from app.maintenance import SessionScope
from app.models import AutocompleteTerm
from app.repositories.autocomplete_repository import AutocompleteRepository
from app.repositories.character_repository import CharacterRepository

logger = logging.getLogger("app.maintenance.autocomplete_recount")

BATCH_SIZE = 500
CHARACTER_BATCH_SIZE = 200

# Marks a version whose layout couldn't be read.
_UNREADABLE = object()


async def _count_term_uses(
    db_session: AsyncSession, list_ids: dict[tuple[str, str], int]
) -> tuple[dict[tuple[int, str], tuple[str, int]], int]:
    """How many live characters use each term, as ``(list id, search name) ->
    (name, count)``, and how many characters couldn't be read."""
    repository = CharacterRepository(db_session, principal=None)
    uses: dict[tuple[int, str], tuple[str, int]] = {}
    unreadable = 0
    # Per version: its layout, None if it has no autocomplete fields.
    layouts: dict[int, object] = {}
    last_id = 0
    while characters := await repository.get_batch_refs(last_id, CHARACTER_BATCH_SIZE):
        last_id = characters[-1].id
        for version_id in {c.sheet_template_version_id for c in characters}:
            if version_id in layouts:
                continue
            layout = await repository.get_version_layout(version_id)
            try:
                if not isinstance(layout, dict):
                    raise TypeError("Layout isn't an object")
                layouts[version_id] = (
                    layout if has_autocomplete_fields(layout) else None
                )
            except Exception:
                logger.exception("Unreadable layout on version %s", version_id)
                layouts[version_id] = _UNREADABLE

        values = await repository.get_values(
            [
                c.id
                for c in characters
                if layouts[c.sheet_template_version_id] not in (None, _UNREADABLE)
            ]
        )
        for character in characters:
            layout = layouts[character.sheet_template_version_id]
            if layout is None:
                continue
            try:
                if layout is _UNREADABLE:
                    raise TypeError("Its layout is unreadable")
                own_values = values.get(character.id)
                if own_values is not None and not isinstance(own_values, dict):
                    raise TypeError("Values aren't an object")
                terms = collect_terms(own_values, layout)
            except Exception:
                logger.exception("Skipped character %s", character.id)
                unreadable += 1
                continue
            for (key, search_name), name in terms.items():
                list_id = list_ids.get((character.system_id, key))
                if list_id is not None:
                    first_name, count = uses.get((list_id, search_name), (name, 0))
                    uses[list_id, search_name] = (first_name, count + 1)
    return uses, unreadable


async def recount_terms(db_session: AsyncSession) -> str:
    repository = AutocompleteRepository(db_session)
    started = await repository.get_oldest_transaction_start()
    uses, unreadable = await _count_term_uses(
        db_session, await repository.get_all_list_ids()
    )
    terms = {
        (t.list_id, t.search_name): t for t in await repository.get_all_term_uses()
    }

    removed: set[int] = set()
    # An unread character might be the only user of a term.
    if not unreadable:
        unused = [
            term.id
            for key, term in sorted(terms.items())
            if key not in uses and term.status == AutocompleteTerm.Status.PENDING
        ]
        for ids in batched(unused, BATCH_SIZE):
            removed |= await repository.delete_stale_pending_terms(list(ids), started)
            await db_session.commit()

    rows = []
    added = corrected = 0
    for key in sorted(terms.keys() | uses.keys()):
        term = terms.get(key)
        name, count = uses.get(key, (None, 0))
        if term is None:
            added += 1
        # A use recorded during the scan isn't in `uses`; the next run counts it.
        elif (
            term.id in removed or term.use_count == count or term.updated_at >= started
        ):
            continue
        else:
            name = term.name
            corrected += 1
        list_id, search_name = key
        rows.append(
            {
                "list_id": list_id,
                "search_name": search_name,
                "name": name,
                "use_count": count,
            }
        )
    for batch in batched(rows, BATCH_SIZE):
        await repository.set_use_counts(list(batch), started)
        await db_session.commit()

    summary = f"{corrected} corrected, {added} added, {len(removed)} removed"
    if unreadable:
        summary += (
            f"; {unreadable} unreadable characters skipped, so nothing was removed"
        )
    return summary


async def run(session_scope: SessionScope) -> str:
    async with session_scope() as db_session:
        return await recount_terms(db_session)
