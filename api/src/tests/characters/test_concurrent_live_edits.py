import asyncio

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete, select, text

from app.database import session_manager
from app.main import create_app
from app.models import (
    Character,
    Publisher,
    SheetTemplate,
    SheetTemplateVersion,
    System,
    User,
)
from app.repositories import CharacterRepository, SheetTemplateRepository
from tests.factories import ActivatedUserFactory, SystemFactory

LAYOUT = {
    "schema_version": 1,
    "elements": [
        {"type": "input", "name": "name", "id": "nm1"},
        {"type": "input", "name": "hp", "id": "hp1", "live": True},
        {"type": "input", "name": "ammo", "id": "am1", "live": True},
    ],
}


@pytest.fixture
async def committed(test_engine):
    """A user and their character, committed: two connections can only contend for
    a row both can see, which the shared rolled-back session never offers."""
    async with session_manager.session() as session:
        user = ActivatedUserFactory.build()
        system = SystemFactory.build(id="concurrent")
        session.add_all([user, system])
        await session.flush()
        template_repository = SheetTemplateRepository(session, principal=user)
        template = await template_repository.create(
            name="Live", system_id=system.id, layout=LAYOUT
        )
        version = await template_repository.publish(
            await template_repository.get_draft(template.id)
        )
        character = await CharacterRepository(session, principal=user).create(
            sheet_template_id=template.id,
            sheet_template_version_id=version.id,
            label="Aria",
        )
        character.values = {"hp1": "10", "am1": "20"}

    yield user, character

    async with session_manager.session() as session:
        for statement in (
            delete(Character).where(Character.id == character.id),
            delete(SheetTemplateVersion).where(
                SheetTemplateVersion.sheet_template_id == template.id
            ),
            delete(SheetTemplate).where(SheetTemplate.id == template.id),
            delete(System).where(System.id == system.id),
            delete(Publisher).where(Publisher.id == system.publisher_id),
            delete(User).where(User.id == user.id),
        ):
            await session.execute(statement)


async def _wait_until_blocked():
    """Until another connection to this database is waiting for a lock."""
    async with asyncio.timeout(10):
        while True:
            async with session_manager.session() as session:
                blocked = await session.scalar(
                    text(
                        "SELECT count(*) FROM pg_stat_activity "
                        "WHERE datname = current_database() "
                        "AND wait_event_type = 'Lock'"
                    )
                )
            if blocked:
                return
            await asyncio.sleep(0.02)


async def test_simultaneous_live_edits_both_survive(committed):
    user, character = committed
    transport = ASGITransport(app=create_app(init_db=False))
    headers = {"Authorization": f"Bearer {user.generate_jwt()}"}

    async with AsyncClient(
        transport=transport, base_url="http://test", headers=headers
    ) as client:
        async with session_manager.session() as session:
            repository = CharacterRepository(session, principal=user)
            first = await repository.get_for_update(character.id)
            await repository.set_live_value(first, ["hp1"], "7")

            second = asyncio.create_task(
                client.patch(
                    f"/characters/{character.id}/live_values",
                    json={"path": ["am1"], "value": "19"},
                )
            )
            await _wait_until_blocked()

        response = await second

    assert response.status_code == 200
    async with session_manager.session() as session:
        values = await session.scalar(
            select(Character.values).where(Character.id == character.id)
        )
    assert values == {"hp1": "7", "am1": "19"}
