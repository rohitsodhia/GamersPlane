from collections.abc import Collection

from sqlalchemy import case, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AutocompleteList, AutocompleteTerm, SheetTemplate


class AutocompleteRepository:
    def __init__(self, db_session: AsyncSession):
        self.db_session = db_session

    async def get_list_keys(self, system_id: str, keys: Collection[str]) -> set[str]:
        """Which of `keys` are lists of the system."""
        query = (
            select(AutocompleteList.key)
            .where(AutocompleteList.system_id == system_id)
            .where(AutocompleteList.key.in_(keys))
        )
        return set(await self.db_session.scalars(query))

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
