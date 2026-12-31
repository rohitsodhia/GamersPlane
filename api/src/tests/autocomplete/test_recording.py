import pytest
from sqlalchemy import select

from app.models import AutocompleteList, AutocompleteTerm
from app.repositories import CharacterRepository, SheetTemplateRepository
from tests.factories import (
    ActivatedUserFactory,
    AutocompleteListFactory,
    AutocompleteTermFactory,
    SystemFactory,
)

Status = AutocompleteTerm.Status


def _input(name, field_id, key, **extra):
    return {"type": "input", "name": name, "id": field_id, "autocomplete": key, **extra}


LAYOUT = {
    "schema_version": 1,
    "elements": [
        _input("skill", "skl1", "skills", live=True),
        _input("other", "oth1", "skills"),
        _input("item", "itm1", "items"),
        _input("feat", "ft1", "feats"),
    ],
}


@pytest.fixture
async def owner(create, wrap_in_savepoint):
    return await create(ActivatedUserFactory)


@pytest.fixture
async def system(create, wrap_in_savepoint):
    return await create(SystemFactory, id="dnd5e")


@pytest.fixture
async def lists(create, system):
    """The system has no "feats" list, though the layout names one."""
    return {
        key: await create(AutocompleteListFactory, system_id=system.id, key=key)
        for key in ("skills", "items")
    }


@pytest.fixture
async def repository(db_session, owner):
    return CharacterRepository(db_session, principal=owner)


@pytest.fixture
async def character(db_session, owner, system, repository):
    templates = SheetTemplateRepository(db_session, principal=owner)
    template = await templates.create(
        name="Fighter", system_id=system.id, layout=LAYOUT
    )
    version = await templates.publish(await templates.get_draft(template.id))
    character = await repository.create(
        sheet_template_id=template.id,
        sheet_template_version_id=version.id,
        label="Aria",
    )
    return await repository.get(character.id)


async def _terms(db_session):
    """Every term as ``(system, list, name, status, use count)``."""
    query = (
        select(
            AutocompleteList.system_id,
            AutocompleteList.key,
            AutocompleteTerm.name,
            AutocompleteTerm.status,
            AutocompleteTerm.use_count,
        )
        .join(AutocompleteList, AutocompleteList.id == AutocompleteTerm.list_id)
        .order_by(
            AutocompleteList.system_id, AutocompleteList.key, AutocompleteTerm.name
        )
    )
    return [tuple(row) for row in await db_session.execute(query)]


class TestRecordOnUpdate:
    async def test_adds_new_values_as_pending_to_their_lists(
        self, db_session, repository, character, lists
    ):
        await repository.update(character, values={"skl1": "Stealth", "itm1": "Rope"})

        assert await _terms(db_session) == [
            ("dnd5e", "items", "Rope", Status.PENDING, 1),
            ("dnd5e", "skills", "Stealth", Status.PENDING, 1),
        ]

    @pytest.mark.parametrize("status", list(Status))
    async def test_counts_a_known_term_without_changing_its_name_or_status(
        self, create, db_session, repository, character, lists, status
    ):
        await create(
            AutocompleteTermFactory,
            list_id=lists["skills"].id,
            name="Stealth",
            status=status,
            use_count=4,
        )

        await repository.update(character, values={"skl1": "STEALTH"})

        assert await _terms(db_session) == [("dnd5e", "skills", "Stealth", status, 5)]

    async def test_counts_a_term_once_per_character(
        self, db_session, repository, character, lists
    ):
        await repository.update(character, values={"skl1": "Stealth"})
        await repository.update(
            character, values={"skl1": "stealth!", "oth1": "Stealth"}
        )

        assert await _terms(db_session) == [
            ("dnd5e", "skills", "Stealth", Status.PENDING, 1)
        ]

        # Removing it doesn't count down.
        await repository.update(character, values={})

        assert await _terms(db_session) == [
            ("dnd5e", "skills", "Stealth", Status.PENDING, 1)
        ]

    async def test_skips_a_key_with_no_list(
        self, db_session, repository, character, lists
    ):
        await repository.update(character, values={"ft1": "Alert", "itm1": "Rope"})

        assert await _terms(db_session) == [
            ("dnd5e", "items", "Rope", Status.PENDING, 1)
        ]

    async def test_saves_when_no_key_has_a_list(
        self, db_session, repository, character, lists
    ):
        await repository.update(character, values={"ft1": "Alert"})

        assert await _terms(db_session) == []

    async def test_leaves_other_systems_lists_alone(
        self, create, db_session, repository, character, lists
    ):
        other = await create(SystemFactory, id="pathfinder")
        other_list = await create(
            AutocompleteListFactory, system_id=other.id, key="skills"
        )
        await create(
            AutocompleteTermFactory, list_id=other_list.id, name="Stealth", use_count=4
        )

        await repository.update(character, values={"skl1": "Stealth"})

        assert await _terms(db_session) == [
            ("dnd5e", "skills", "Stealth", Status.PENDING, 1),
            ("pathfinder", "skills", "Stealth", Status.APPROVED, 4),
        ]

    async def test_records_for_a_character_of_a_deleted_template(
        self, db_session, owner, repository, character, lists
    ):
        await SheetTemplateRepository(db_session, principal=owner).delete(
            character.sheet_template
        )

        await repository.update(character, values={"skl1": "Stealth"})

        assert await _terms(db_session) == [
            ("dnd5e", "skills", "Stealth", Status.PENDING, 1)
        ]


class TestRecordOnLiveValue:
    async def test_records_only_the_value_that_changed(
        self, db_session, repository, character, lists
    ):
        character.values = {"itm1": "Rope"}
        await db_session.flush()

        await repository.set_live_value(character, ["skl1"], "Stealth")

        assert await _terms(db_session) == [
            ("dnd5e", "skills", "Stealth", Status.PENDING, 1)
        ]
