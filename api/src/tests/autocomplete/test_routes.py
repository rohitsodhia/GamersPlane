import pytest

from app.models import AutocompleteTerm
from tests.factories import (
    AutocompleteListFactory,
    AutocompleteTermFactory,
    SystemFactory,
)


@pytest.fixture
async def system(create, wrap_in_savepoint):
    return await create(SystemFactory, id="dnd5e")


@pytest.fixture
async def skills(create, system):
    return await create(AutocompleteListFactory, system_id=system.id, key="skills")


@pytest.fixture
def add_term(create, skills):
    async def _add_term(name, **kwargs):
        kwargs.setdefault("list_id", skills.id)
        return await create(AutocompleteTermFactory, name=name, **kwargs)

    return _add_term


async def _search(client, search, key="skills"):
    response = await client.get(f"/autocomplete/dnd5e/{key}", params={"search": search})
    assert response.status_code == 200
    return response.json()["terms"]


class TestGetSystemLists:
    async def test_lists_the_systems_lists_by_label(
        self, authed_client, create, system
    ):
        client, _user = authed_client
        other_system = await create(SystemFactory, id="pathfinder")
        for system_id, key, label in [
            (system.id, "abilities", "Skills"),
            (system.id, "talents", "Feats"),
            (other_system.id, "spells", "Spells"),
        ]:
            await create(
                AutocompleteListFactory, system_id=system_id, key=key, label=label
            )

        response = await client.get("/autocomplete/dnd5e")

        assert response.status_code == 200
        assert response.json() == {
            "lists": [
                {"key": "talents", "label": "Feats"},
                {"key": "abilities", "label": "Skills"},
            ]
        }


class TestSearchTerms:
    async def test_suggests_only_approved_terms(self, authed_client, add_term):
        client, _user = authed_client
        for status in AutocompleteTerm.Status:
            await add_term(f"Stealth {status.value}", status=status)

        assert await _search(client, "stealth") == ["Stealth approved"]

    async def test_orders_prefix_matches_then_use_count_then_name(
        self, authed_client, add_term
    ):
        client, _user = authed_client
        await add_term("Deep Art", use_count=50)
        await add_term("Artisan", use_count=1)
        await add_term("Artful", use_count=1)
        await add_term("Art", use_count=2)
        await add_term("Artistry", use_count=3)
        await add_term("History", use_count=99)

        assert await _search(client, "art") == [
            "Artistry",
            "Art",
            "Artful",
            "Artisan",
            "Deep Art",
        ]

    async def test_returns_at_most_ten(self, authed_client, add_term):
        client, _user = authed_client
        for index in range(11):
            await add_term(f"Lore {index:02}")

        assert await _search(client, "lore") == [f"Lore {n:02}" for n in range(10)]

    async def test_normalizes_the_search(self, authed_client, add_term):
        client, _user = authed_client
        await add_term("Thieves' Tools")

        assert await _search(client, "  THÍEVES-tools% ") == ["Thieves' Tools"]

    async def test_a_search_with_nothing_to_match_returns_nothing(
        self, authed_client, add_term
    ):
        client, _user = authed_client
        await add_term("Stealth")

        assert await _search(client, "%_") == []

    async def test_keeps_systems_and_lists_apart(
        self, authed_client, add_term, create, system
    ):
        client, _user = authed_client
        other_system = await create(SystemFactory, id="pathfinder")
        other_system_list = await create(
            AutocompleteListFactory, system_id=other_system.id, key="skills"
        )
        items = await create(AutocompleteListFactory, system_id=system.id, key="items")
        await add_term("Stealth")
        await add_term("Stealth Kit", list_id=items.id)
        await add_term("Stealthy", list_id=other_system_list.id)

        assert await _search(client, "stealth") == ["Stealth"]

    async def test_an_unknown_list_is_empty(self, authed_client, add_term):
        client, _user = authed_client
        await add_term("Stealth")

        assert await _search(client, "stealth", key="nope") == []

    async def test_rejects_an_overlong_search(self, authed_client):
        client, _user = authed_client

        response = await client.get(
            "/autocomplete/dnd5e/skills", params={"search": "a" * 101}
        )

        assert response.status_code == 422
