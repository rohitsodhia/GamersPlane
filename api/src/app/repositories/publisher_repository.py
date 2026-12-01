from datetime import UTC, datetime

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Publisher, System


class PublisherRepository:
    def __init__(self, db_session: AsyncSession):
        self.db_session = db_session

    async def add(self, name: str, website: str | None) -> Publisher:
        publisher = Publisher(name=name, website=website)
        self.db_session.add(publisher)
        await self.db_session.flush()
        return publisher

    async def get_all(self) -> list[Publisher]:
        result = await self.db_session.scalars(select(Publisher))
        return list(result.all())

    async def get(self, publisher_id: int) -> Publisher | None:
        return await self.db_session.scalar(
            select(Publisher).where(Publisher.id == publisher_id)
        )

    async def get_all_with_system_counts(self) -> list[tuple[Publisher, int]]:
        """Every publisher by name, with the number of systems using it."""
        system_count = (
            select(func.count(System.id))
            .where(System.publisher_id == Publisher.id)
            .correlate(Publisher)
            .scalar_subquery()
        )
        result = await self.db_session.execute(
            select(Publisher, system_count).order_by(
                func.lower(Publisher.name), Publisher.id
            )
        )
        return [(publisher, count) for publisher, count in result.all()]

    async def count_systems(self, publisher_id: int) -> int:
        return (
            await self.db_session.scalar(
                select(func.count(System.id)).where(System.publisher_id == publisher_id)
            )
            or 0
        )

    async def name_exists(self, name: str, exclude_id: int | None = None) -> bool:
        """Case-insensitive; `exclude_id` lets a publisher keep its own name."""
        query = select(Publisher.id).where(func.lower(Publisher.name) == name.lower())
        if exclude_id is not None:
            query = query.where(Publisher.id != exclude_id)
        return await self.db_session.scalar(query.limit(1)) is not None

    async def update(
        self, publisher: Publisher, name: str, website: str | None
    ) -> Publisher:
        publisher.name = name
        publisher.website = website
        await self.db_session.flush()
        return publisher

    async def delete(self, publisher: Publisher) -> None:
        publisher.deleted = datetime.now(UTC)
        await self.db_session.flush()
