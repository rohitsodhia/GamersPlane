from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Genre


class GenreRepository:
    def __init__(self, db_session: AsyncSession):
        self.db_session = db_session

    async def add(self, genre: str) -> Genre:
        obj = Genre(genre=genre)
        self.db_session.add(obj)
        await self.db_session.flush()
        return obj

    async def get_all(self) -> list[Genre]:
        result = await self.db_session.scalars(
            select(Genre).order_by(func.lower(Genre.genre), Genre.id)
        )
        return list(result.all())

    async def get_by_ids(self, ids: list[int]) -> list[Genre]:
        result = await self.db_session.scalars(select(Genre).where(Genre.id.in_(ids)))
        return list(result.all())

    async def name_exists(self, genre: str) -> bool:
        """Case-insensitive."""
        return (
            await self.db_session.scalar(
                select(Genre.id)
                .where(func.lower(Genre.genre) == genre.lower())
                .limit(1)
            )
            is not None
        )
