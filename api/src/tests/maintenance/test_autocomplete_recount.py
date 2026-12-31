from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select

from app.autocomplete.terms import normalize_search_name
from app.maintenance import autocomplete_recount
from app.models import AutocompleteTerm
from app.repositories import (
    AutocompleteRepository,
    CharacterRepository,
    SheetTemplateRepository,
)
from tests.factories import (
    ActivatedUserFactory,
    AutocompleteListFactory,
    AutocompleteTermFactory,
    SystemFactory,
)

Status = AutocompleteTerm.Status

LONG_AGO = datetime(2025, 1, 1, tzinfo=UTC)


def _input(name, field_id, key="skills"):
    return {"type": "input", "name": name, "id": field_id, "autocomplete": key}


LAYOUT = {
    "schema_version": 1,
    "elements": [_input("skill", "skl1"), _input("other", "oth1")],
}


@pytest.fixture
async def owner(create, wrap_in_savepoint):
    return await create(ActivatedUserFactory)


@pytest.fixture
async def system(create, wrap_in_savepoint):
    return await create(SystemFactory, id="dnd5e")


@pytest.fixture
async def skills(create, system):
    return await create(AutocompleteListFactory, system_id=system.id, key="skills")


@pytest.fixture
def templates(db_session, owner):
    return SheetTemplateRepository(db_session, principal=owner)


@pytest.fixture
def add_template(templates, system):
    async def _add_template(layout=LAYOUT):
        template = await templates.create(
            name="Fighter", system_id=system.id, layout=layout
        )
        version = await templates.publish(await templates.get_draft(template.id))
        return template, version

    return _add_template


@pytest.fixture
def add_character(db_session, owner):
    """A character whose values are stored without recording any terms."""

    async def _add_character(template_and_version, values, **attributes):
        template, version = template_and_version
        character = await CharacterRepository(db_session, principal=owner).create(
            sheet_template_id=template.id,
            sheet_template_version_id=version.id,
            label="Aria",
        )
        character.values = values
        for name, value in attributes.items():
            setattr(character, name, value)
        await db_session.flush()
        return character

    return _add_character


@pytest.fixture
def add_term(create, skills):
    async def _add_term(name, use_count=0, status=Status.PENDING, **kwargs):
        return await create(
            AutocompleteTermFactory,
            list_id=skills.id,
            name=name,
            use_count=use_count,
            status=status,
            **{"created_at": LONG_AGO, "updated_at": LONG_AGO, **kwargs},
        )

    return _add_term


async def _terms(db_session):
    """``name -> (status, use count)``."""
    rows = await db_session.execute(
        select(
            AutocompleteTerm.name, AutocompleteTerm.status, AutocompleteTerm.use_count
        )
    )
    return {name: (status, count) for name, status, count in rows}


class TestAutocompleteRecount:
    async def test_sets_each_count_to_the_characters_using_the_term(
        self,
        create,
        db_session,
        run_step,
        templates,
        add_template,
        add_character,
        add_term,
        monkeypatch,
    ):
        monkeypatch.setattr(autocomplete_recount, "CHARACTER_BATCH_SIZE", 1)
        monkeypatch.setattr(autocomplete_recount, "BATCH_SIZE", 1)
        fighter = await add_template()
        await add_character(fighter, {"skl1": "Stealth", "oth1": "stealth!"})
        await add_character(fighter, {"skl1": "STEALTH", "oth1": "Arcana"})
        await add_character(fighter, {"skl1": "Arcana"}, deleted=LONG_AGO)
        removed_template = await add_template()
        await add_character(removed_template, {"skl1": "History"})
        await templates.delete(removed_template[0])
        await add_term("Stealth", use_count=0, status=Status.APPROVED)
        arcana = await add_term("Arcana", use_count=8)
        await add_term("Gone")
        await add_term("Approved", use_count=3, status=Status.APPROVED)
        await add_term("Rejected", use_count=3, status=Status.REJECTED)
        # The same key in a system these characters aren't in.
        other_system = await create(SystemFactory, id="pathfinder")
        other_list = await create(
            AutocompleteListFactory, system_id=other_system.id, key="skills"
        )
        await create(AutocompleteTermFactory, list_id=other_list.id, name="Elsewhere")

        summary = await run_step(autocomplete_recount.recount_terms)

        assert summary == "4 corrected, 1 added, 1 removed"
        assert await _terms(db_session) == {
            "Elsewhere": (Status.APPROVED, 0),
            "Stealth": (Status.APPROVED, 2),
            "Arcana": (Status.PENDING, 1),
            "History": (Status.PENDING, 1),
            "Approved": (Status.APPROVED, 0),
            "Rejected": (Status.REJECTED, 0),
        }
        updated = await db_session.scalar(
            select(AutocompleteTerm.updated_at).where(AutocompleteTerm.id == arcana.id)
        )
        assert updated == LONG_AGO

    async def test_reads_each_character_with_its_own_versions_layout(
        self,
        create,
        db_session,
        run_step,
        system,
        skills,
        templates,
        add_template,
        add_character,
    ):
        items = await create(AutocompleteListFactory, system_id=system.id, key="items")
        template, first = await add_template()
        await templates.save_draft(
            template,
            layout={
                "schema_version": 1,
                "elements": [_input("skill", "skl1", "items")],
            },
        )
        second = await templates.publish(await templates.get_draft(template.id))
        await add_character((template, first), {"skl1": "Stealth"})
        await add_character((template, second), {"skl1": "Rope"})

        await run_step(autocomplete_recount.recount_terms)

        rows = await db_session.execute(
            select(AutocompleteTerm.list_id, AutocompleteTerm.name)
        )
        assert {tuple(row) for row in rows} == {
            (skills.id, "Stealth"),
            (items.id, "Rope"),
        }

    @pytest.mark.parametrize("times", ["created_at", "updated_at"])
    async def test_keeps_an_unused_pending_term_touched_since_the_run_started(
        self, db_session, run_step, add_term, times
    ):
        await add_term("Fresh", **{times: datetime.now(UTC) + timedelta(hours=1)})

        summary = await run_step(autocomplete_recount.recount_terms)

        assert summary == "0 corrected, 0 added, 0 removed"
        assert await _terms(db_session) == {"Fresh": (Status.PENDING, 0)}

    async def test_leaves_the_count_of_a_term_updated_since_the_run_started(
        self, db_session, run_step, add_term
    ):
        await add_term(
            "Fresh", use_count=5, updated_at=datetime.now(UTC) + timedelta(hours=1)
        )

        summary = await run_step(autocomplete_recount.recount_terms)

        assert summary == "0 corrected, 0 added, 0 removed"
        assert await _terms(db_session) == {"Fresh": (Status.PENDING, 5)}

    @pytest.mark.parametrize(
        "bad_layout, bad_values",
        [
            (LAYOUT, ["Stealth"]),
            # An unhashable node type can't be walked.
            ({"elements": [{"type": [], "name": "skill"}]}, {}),
        ],
        ids=["values", "layout"],
    )
    async def test_skips_an_unreadable_character_and_removes_nothing(
        self,
        db_session,
        run_step,
        add_template,
        add_character,
        add_term,
        maintenance_log,
        bad_layout,
        bad_values,
    ):
        template, version = await add_template()
        bad_template, bad_version = await add_template()
        # Set behind the repository, which would reject it.
        bad_version.layout = bad_layout
        bad = await add_character((bad_template, bad_version), bad_values)
        await add_character((template, version), {"skl1": "Stealth"})
        await add_term("Gone")

        summary = await run_step(autocomplete_recount.recount_terms)

        assert summary == (
            "0 corrected, 1 added, 0 removed; "
            "1 unreadable characters skipped, so nothing was removed"
        )
        assert await _terms(db_session) == {
            "Stealth": (Status.PENDING, 1),
            "Gone": (Status.PENDING, 0),
        }
        assert f"Skipped character {bad.id}" in maintenance_log.messages


def _row(list_id, name, use_count):
    return {
        "list_id": list_id,
        "search_name": normalize_search_name(name),
        "name": name,
        "use_count": use_count,
    }


class TestSetUseCounts:
    async def test_skips_the_rows_of_a_list_that_no_longer_exists(
        self, db_session, skills
    ):
        repository = AutocompleteRepository(db_session)
        gone = _row(skills.id + 1000, "Rope", 1)

        # A batch with nothing left to write, then a mixed one.
        await repository.set_use_counts([gone], datetime.now(UTC))
        await repository.set_use_counts(
            [_row(skills.id, "Stealth", 2), gone], datetime.now(UTC)
        )

        assert await _terms(db_session) == {"Stealth": (Status.PENDING, 2)}

    async def test_leaves_a_term_updated_since_the_given_time(
        self, db_session, skills, add_term
    ):
        # Saved after the recount read the terms, so its row looks like a new one.
        await add_term("Fresh", use_count=1, updated_at=datetime.now(UTC))

        await AutocompleteRepository(db_session).set_use_counts(
            [_row(skills.id, "Fresh", 7)], LONG_AGO + timedelta(days=1)
        )

        assert await _terms(db_session) == {"Fresh": (Status.PENDING, 1)}
