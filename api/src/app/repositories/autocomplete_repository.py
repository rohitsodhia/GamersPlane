from collections.abc import Collection
from datetime import datetime

from sqlalchemy import Select, case, delete, func, select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AutocompleteList, AutocompleteTerm, SheetTemplate, System


def _list_data_query() -> Select:
    counts = [
        func.count(AutocompleteTerm.id)
        .filter(AutocompleteTerm.status == status)
        .label(f"{status.value}_count")
        for status in AutocompleteTerm.Status
    ]
    return (
        select(
            AutocompleteList.id,
            AutocompleteList.system_id,
            System.name.label("system_name"),
            AutocompleteList.key,
            AutocompleteList.label,
            *counts,
        )
        .join(System, System.id == AutocompleteList.system_id)
        .outerjoin(AutocompleteTerm, AutocompleteTerm.list_id == AutocompleteList.id)
        .group_by(AutocompleteList.id, System.id)
    )


def _term_data_query() -> Select:
    return (
        select(
            AutocompleteTerm.id,
            AutocompleteTerm.name,
            AutocompleteTerm.status,
            AutocompleteTerm.use_count,
            AutocompleteList.id.label("list_id"),
            AutocompleteList.label.label("list_label"),
            System.id.label("system_id"),
            System.name.label("system_name"),
        )
        .join(AutocompleteList, AutocompleteList.id == AutocompleteTerm.list_id)
        .join(System, System.id == AutocompleteList.system_id)
    )


class AutocompleteRepository:
    """Anything locking several of a list's terms, or writing ones for a list that
    may be gone, locks the list's row first, several lists in id order. Writers of
    use counts share the lock; deleting a list or approving terms takes it alone."""

    def __init__(self, db_session: AsyncSession):
        self.db_session = db_session

    async def _share_lists(self, list_ids: Collection[int] | Select) -> set[int]:
        """Returns the ids of the lists that still exist."""
        query = (
            select(AutocompleteList.id)
            .where(AutocompleteList.id.in_(list_ids))
            .order_by(AutocompleteList.id)
            .with_for_update(read=True, key_share=True)
        )
        return set(await self.db_session.scalars(query))

    async def _lock_list(self, list_id: int) -> None:
        await self.db_session.execute(
            select(AutocompleteList.id)
            .where(AutocompleteList.id == list_id)
            .with_for_update()
        )

    async def get_list_keys(self, system_id: str, keys: Collection[str]) -> set[str]:
        """Which of `keys` are lists of the system."""
        query = (
            select(AutocompleteList.key)
            .where(AutocompleteList.system_id == system_id)
            .where(AutocompleteList.key.in_(keys))
        )
        return set(await self.db_session.scalars(query))

    async def get_system_lists(self, system_id: str) -> list:
        """The ``key`` and ``label`` of each of the system's lists, by label."""
        query = (
            select(AutocompleteList.key, AutocompleteList.label)
            .where(AutocompleteList.system_id == system_id)
            .order_by(AutocompleteList.label, AutocompleteList.id)
        )
        return list((await self.db_session.execute(query)).all())

    async def get_lists(self) -> list:
        """Every list by system, then label, with its term counts by status."""
        query = _list_data_query().order_by(
            System.sort_name, System.id, AutocompleteList.label, AutocompleteList.id
        )
        return list((await self.db_session.execute(query)).all())

    async def get_list_data(self, list_id: int):
        """A list as :meth:`get_lists` returns it."""
        query = _list_data_query().where(AutocompleteList.id == list_id)
        return (await self.db_session.execute(query)).one()

    async def get_list(self, list_id: int) -> AutocompleteList | None:
        return await self.db_session.get(AutocompleteList, list_id)

    async def add_list(self, system_id: str, key: str, label: str) -> AutocompleteList:
        term_list = AutocompleteList(system_id=system_id, key=key, label=label)
        self.db_session.add(term_list)
        await self.db_session.flush()
        return term_list

    async def set_list_label(self, term_list: AutocompleteList, label: str) -> None:
        term_list.label = label
        await self.db_session.flush()

    async def delete_list(self, term_list: AutocompleteList) -> None:
        """Delete the list and its terms."""
        await self._lock_list(term_list.id)
        await self.db_session.execute(
            delete(AutocompleteTerm).where(AutocompleteTerm.list_id == term_list.id)
        )
        await self.db_session.delete(term_list)
        await self.db_session.flush()

    async def get_terms(
        self,
        status: AutocompleteTerm.Status,
        *,
        system_id: str | None,
        list_id: int | None,
        search: str | None,
        by_name: bool,
        page: int,
        per_page: int,
    ) -> tuple[list, int]:
        """A page of the terms matching the filters (`search` already
        normalized), and how many match in all."""
        query = _term_data_query().where(AutocompleteTerm.status == status)
        if system_id is not None:
            query = query.where(AutocompleteList.system_id == system_id)
        if list_id is not None:
            query = query.where(AutocompleteList.id == list_id)
        if search is not None:
            query = query.where(
                AutocompleteTerm.search_name.contains(search, autoescape=True)
            )
        total = await self.db_session.scalar(
            select(func.count()).select_from(query.subquery())
        )
        order = [AutocompleteTerm.search_name, AutocompleteTerm.id]
        if not by_name:
            order.insert(0, AutocompleteTerm.use_count.desc())
        query = query.order_by(*order).limit(per_page).offset((page - 1) * per_page)
        return list((await self.db_session.execute(query)).all()), total or 0

    async def get_term_data(self, term_id: int):
        """A term as :meth:`get_terms` returns it."""
        query = _term_data_query().where(AutocompleteTerm.id == term_id)
        return (await self.db_session.execute(query)).one()

    async def get_term(self, term_id: int) -> AutocompleteTerm | None:
        return await self.db_session.get(AutocompleteTerm, term_id)

    async def update_term(
        self,
        term: AutocompleteTerm,
        *,
        name: str | None,
        status: AutocompleteTerm.Status | None,
    ) -> None:
        """Change whichever of the values are given. `name` must have the term's
        search name; see :meth:`replace_term` for one that doesn't."""
        if name is not None:
            term.name = name
        if status is not None:
            term.status = status
        await self.db_session.flush()

    async def replace_term(
        self, term: AutocompleteTerm, name: str, search_name: str
    ) -> int:
        """Reject `term` in favour of an approved `name`, returning that one's id.
        Characters still hold the old text, so without its rejected row it would
        be queued again."""
        await self.add_approved_terms(term.list_id, {search_name: name})
        term.status = AutocompleteTerm.Status.REJECTED
        await self.db_session.flush()
        return await self.db_session.scalar(
            select(AutocompleteTerm.id)
            .where(AutocompleteTerm.list_id == term.list_id)
            .where(AutocompleteTerm.search_name == search_name)
        )

    async def add_approved_terms(
        self, list_id: int, names: dict[str, str]
    ) -> dict[str, int]:
        """Put each of `names` (``search name -> name``) in the list as approved.
        A pending or rejected one is approved under the given spelling; an
        approved one is left alone. Returns the count of each outcome."""
        await self._lock_list(list_id)
        added: set[str] = set()
        approved = 0
        if names:
            statement = (
                insert(AutocompleteTerm)
                .values(
                    [
                        {
                            "list_id": list_id,
                            "search_name": search_name,
                            "name": name,
                            "status": AutocompleteTerm.Status.APPROVED,
                            "use_count": 0,
                        }
                        for search_name, name in names.items()
                    ]
                )
                # Rather than looking first: a character save can add one meanwhile.
                .on_conflict_do_nothing(index_elements=["list_id", "search_name"])
                .returning(AutocompleteTerm.search_name)
            )
            added = set(await self.db_session.scalars(statement))
            query = (
                select(AutocompleteTerm)
                .where(AutocompleteTerm.list_id == list_id)
                .where(AutocompleteTerm.search_name.in_(names.keys() - added))
                .where(AutocompleteTerm.status != AutocompleteTerm.Status.APPROVED)
            )
            for term in await self.db_session.scalars(query):
                term.status = AutocompleteTerm.Status.APPROVED
                term.name = names[term.search_name]
                approved += 1
            await self.db_session.flush()
        return {
            "added": len(added),
            "approved": approved,
            "unchanged": len(names) - len(added) - approved,
        }

    async def record_terms(
        self, sheet_template_id: int, terms: dict[tuple[str, str], str]
    ) -> None:
        """Count one use of each of `terms` (see ``collect_terms``) in the lists of
        the template's system, adding unknown ones as pending. A key with no
        list is skipped."""
        query = (
            select(AutocompleteList.key, AutocompleteList.id)
            .join(SheetTemplate, SheetTemplate.system_id == AutocompleteList.system_id)
            .where(SheetTemplate.id == sheet_template_id)
            .where(AutocompleteList.key.in_({key for key, _ in terms}))
            .order_by(AutocompleteList.id)
            .with_for_update(read=True, key_share=True, of=AutocompleteList)
            # A deleted template's characters are still edited.
            .execution_options(skip_filter=True)
        )
        list_ids = {key: id for key, id in await self.db_session.execute(query)}
        rows = [
            {
                "list_id": list_ids[key],
                "search_name": search_name,
                "name": name,
                "status": AutocompleteTerm.Status.PENDING,
                "use_count": 1,
            }
            for (key, search_name), name in terms.items()
            if key in list_ids
        ]
        if not rows:
            return
        # Concurrent saves then lock shared rows in the same order.
        rows.sort(key=lambda row: (row["list_id"], row["search_name"]))

        statement = insert(AutocompleteTerm).on_conflict_do_update(
            index_elements=["list_id", "search_name"],
            set_={
                "use_count": AutocompleteTerm.use_count + 1,
                "updated_at": func.current_timestamp(),
            },
        )
        # Passed as parameter sets: one VALUES list of a large sheet's terms
        # could exceed Postgres's parameter limit.
        await self.db_session.execute(statement, rows)
        await self.db_session.flush()

    async def get_oldest_transaction_start(self) -> datetime:
        """When the oldest transaction open on this database began (this one, if no
        other is older). Terms are stamped with their transaction's start, so
        anything committed from now on is stamped no earlier than this."""
        return await self.db_session.scalar(
            text(
                "SELECT least(now(), min(xact_start)) FROM pg_stat_activity "
                "WHERE datname = current_database()"
            )
        )

    async def get_all_list_ids(self) -> dict[tuple[str, str], int]:
        """``(system id, key) -> list id`` for every list."""
        query = select(
            AutocompleteList.system_id, AutocompleteList.key, AutocompleteList.id
        )
        return {
            (system_id, key): id
            for system_id, key, id in await self.db_session.execute(query)
        }

    async def get_all_term_uses(self) -> list:
        """Every term's ``id``, ``list_id``, ``search_name``, ``name``, ``status``,
        ``use_count``, and ``updated_at``."""
        query = select(
            AutocompleteTerm.id,
            AutocompleteTerm.list_id,
            AutocompleteTerm.search_name,
            AutocompleteTerm.name,
            AutocompleteTerm.status,
            AutocompleteTerm.use_count,
            AutocompleteTerm.updated_at,
        )
        return list((await self.db_session.execute(query)).all())

    async def set_use_counts(self, rows: list[dict], before: datetime) -> None:
        """Set each row's ``use_count``, adding missing terms as pending. Each row
        has ``list_id``, ``search_name``, ``name``, and ``use_count``; pass them
        ordered by the first two, as ``record_terms`` locks. Rows of deleted lists
        are skipped, as are terms updated since `before`."""
        list_ids = await self._share_lists({row["list_id"] for row in rows})
        rows = [row for row in rows if row["list_id"] in list_ids]
        if not rows:
            return
        statement = insert(AutocompleteTerm)
        statement = statement.on_conflict_do_update(
            index_elements=["list_id", "search_name"],
            # `updated_at` marks terms in recent use, which a recount isn't.
            set_={
                "use_count": statement.excluded.use_count,
                "updated_at": AutocompleteTerm.updated_at,
            },
            where=AutocompleteTerm.updated_at < before,
        )
        await self.db_session.execute(
            statement,
            [{**row, "status": AutocompleteTerm.Status.PENDING} for row in rows],
        )

    async def delete_stale_pending_terms(
        self, term_ids: list[int], before: datetime
    ) -> set[int]:
        """Delete those of `term_ids` that are pending and were neither created nor
        updated since `before`. Returns the ids deleted."""
        await self._share_lists(
            select(AutocompleteTerm.list_id).where(AutocompleteTerm.id.in_(term_ids))
        )
        # A DELETE locks in no set order, so lock in `record_terms`'s first. The
        # "C" collation sorts as Python does.
        await self.db_session.execute(
            select(AutocompleteTerm.id)
            .where(AutocompleteTerm.id.in_(term_ids))
            .order_by(
                AutocompleteTerm.list_id, AutocompleteTerm.search_name.collate("C")
            )
            .with_for_update()
        )
        statement = (
            delete(AutocompleteTerm)
            .where(
                AutocompleteTerm.id.in_(term_ids),
                AutocompleteTerm.status == AutocompleteTerm.Status.PENDING,
                AutocompleteTerm.created_at < before,
                AutocompleteTerm.updated_at < before,
            )
            .returning(AutocompleteTerm.id)
            .execution_options(synchronize_session=False)
        )
        return set(await self.db_session.scalars(statement))

    async def search(
        self, system_id: str, key: str, search: str, limit: int = 10
    ) -> list[str]:
        """Names of the list's approved terms containing `search` (already
        normalized): prefix matches first, then the most used."""
        prefix_first = case(
            (AutocompleteTerm.search_name.startswith(search, autoescape=True), 0),
            else_=1,
        )
        query = (
            select(AutocompleteTerm.name)
            .join(AutocompleteList, AutocompleteList.id == AutocompleteTerm.list_id)
            .where(AutocompleteList.system_id == system_id)
            .where(AutocompleteList.key == key)
            .where(AutocompleteTerm.status == AutocompleteTerm.Status.APPROVED)
            .where(AutocompleteTerm.search_name.contains(search, autoescape=True))
            .order_by(
                prefix_first,
                AutocompleteTerm.use_count.desc(),
                AutocompleteTerm.name.asc(),
            )
            .limit(limit)
        )
        return list(await self.db_session.scalars(query))
