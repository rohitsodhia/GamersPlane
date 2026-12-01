from datetime import UTC, datetime

import pytest

from app.repositories.publisher_repository import PublisherRepository
from tests.factories import SystemFactory


class TestPublisherRepository:
    @pytest.fixture
    async def repository(self, db_session, wrap_in_savepoint):
        return PublisherRepository(db_session)

    async def test_system_counts_ignore_deleted_systems(self, repository, create):
        publisher = await repository.add("Paizo", None)
        await create(SystemFactory, publisher=publisher)
        gone = await create(SystemFactory, publisher=publisher)
        gone.deleted = datetime.now(UTC)
        await create(SystemFactory)

        counts = {
            p.name: count for p, count in await repository.get_all_with_system_counts()
        }

        assert counts["Paizo"] == 1
        assert await repository.count_systems(publisher.id) == 1

    async def test_name_exists_is_case_insensitive_and_can_exclude_self(
        self, repository
    ):
        publisher = await repository.add("Paizo", None)

        assert await repository.name_exists("pAIZO")
        assert not await repository.name_exists("pAIZO", exclude_id=publisher.id)
        assert not await repository.name_exists("Other")

    async def test_deleted_publisher_is_hidden(self, repository):
        publisher = await repository.add("Paizo", None)

        await repository.delete(publisher)

        assert await repository.get(publisher.id) is None
        assert not await repository.name_exists("Paizo")
