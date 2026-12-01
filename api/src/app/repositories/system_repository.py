from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models import Genre, System


class SystemRepository:
    def __init__(self, db_session: AsyncSession):
        self.db_session = db_session

    async def get(self, only_enabled: bool = True):
        query = (
            select(System)
            .order_by(System.sort_name)
            .options(selectinload(System.publisher), selectinload(System.genres))
        )
        if only_enabled:
            query = query.where(System.enabled)
        return await self.db_session.scalars(query)

    async def get_by_id(self, id: str) -> System | None:
        return await self.db_session.get(System, id)

    async def get_with_relations(self, id: str) -> System | None:
        return await self.db_session.scalar(
            select(System)
            .where(System.id == id)
            .options(selectinload(System.publisher), selectinload(System.genres))
        )

    async def id_taken(self, id: str) -> bool:
        """True for soft-deleted systems too: their primary key stays occupied."""
        return (
            await self.db_session.scalar(
                select(System.id)
                .where(System.id == id)
                .execution_options(skip_filter=True)
            )
            is not None
        )

    async def get_by_ids(self, ids: list[str]) -> list[System]:
        systems = await self.db_session.scalars(
            select(System).where(System.id.in_(ids))
        )
        return list(systems)

    async def add(
        self,
        id: str,
        name: str,
        sort_name: str,
        publisher_id: int,
        genres: list[Genre],
        basics: list[dict],
        enabled: bool = True,
        has_logo: bool = False,
    ) -> System:
        system = System(
            id=id,
            name=name,
            sort_name=sort_name,
            publisher_id=publisher_id,
            genres=genres,
            basics=basics,
            enabled=enabled,
            has_logo=has_logo,
        )
        self.db_session.add(system)
        await self.db_session.flush()
        await self.db_session.refresh(system, ["publisher", "genres"])
        return system

    async def update(
        self,
        system: System,
        name: str,
        sort_name: str,
        publisher_id: int,
        genres: list[Genre],
        basics: list[dict],
        enabled: bool,
    ) -> System:
        """`system` must come from `get_with_relations`, so its genres are loaded."""
        system.name = name
        system.sort_name = sort_name
        system.publisher_id = publisher_id
        system.genres = genres
        system.basics = basics
        system.enabled = enabled
        await self.db_session.flush()
        await self.db_session.refresh(system, ["publisher", "genres"])
        return system

    async def set_has_logo(self, system: System, has_logo: bool) -> System:
        system.has_logo = has_logo
        await self.db_session.flush()
        return system

    async def set_enabled(self, system: System, enabled: bool) -> System:
        system.enabled = enabled
        await self.db_session.flush()
        return system
