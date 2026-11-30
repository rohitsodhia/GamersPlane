import pytest

from app.models import UserModAction
from app.repositories import UserModActionRepository
from tests.factories import ActivatedUserFactory

Types = UserModAction.Types


class TestUserModActionRepository:
    @pytest.fixture
    async def repository(self, db_session, wrap_in_savepoint):
        return UserModActionRepository(db_session)

    async def test_create_loads_actor_and_timestamp(self, repository, create):
        target = await create(ActivatedUserFactory)
        actor = await create(ActivatedUserFactory)

        action = await repository.create(target.id, actor.id, Types.NOTE, "hello")

        assert action.id is not None
        assert action.created_at is not None
        assert action.actor.username == actor.username
        assert action.action_type is Types.NOTE

    async def test_get_for_user_is_scoped_and_newest_first(self, repository, create):
        target = await create(ActivatedUserFactory)
        other = await create(ActivatedUserFactory)
        actor = await create(ActivatedUserFactory)
        first = await repository.create(target.id, actor.id, Types.BAN, "reason")
        await repository.create(other.id, actor.id, Types.NOTE, "elsewhere")
        second = await repository.create(target.id, actor.id, Types.UNBAN)

        actions = await repository.get_for_user(target.id)

        assert [a.id for a in actions] == [second.id, first.id]
        assert actions[0].body is None
