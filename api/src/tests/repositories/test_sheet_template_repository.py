import re

import pytest

from app.repositories import SheetTemplateRepository
from app.sheet_templates.defaults import default_template_layout
from app.sheet_templates.layout_validation import SCHEMA_VERSION
from tests.factories import ActivatedUserFactory, SystemFactory


def _strip_ids(node):
    """Recursively drop minted `id` keys, for comparing layouts by shape."""
    if isinstance(node, dict):
        return {k: _strip_ids(v) for k, v in node.items() if k != "id"}
    if isinstance(node, list):
        return [_strip_ids(item) for item in node]
    return node


class TestCreate:
    @pytest.fixture
    async def principal(self, create):
        return await create(ActivatedUserFactory)

    @pytest.fixture
    async def system(self, create):
        return await create(SystemFactory, id="dnd5e")

    @pytest.fixture
    async def repository(self, db_session, principal, wrap_in_savepoint):
        return SheetTemplateRepository(db_session, principal=principal)

    async def test_create_stores_the_given_layout_in_a_draft(self, repository, system):
        layout = {
            "schema_version": 1,
            "elements": [{"type": "section", "content": []}],
        }

        template = await repository.create(
            name="Fighter", system_id=system.id, layout=layout
        )

        draft = await repository.get_draft(template.id)
        assert draft.layout == layout
        assert draft.is_draft
        assert draft.number is None
        assert draft.schema_version == SCHEMA_VERSION

    async def test_create_mints_ids_on_a_copy_of_the_given_layout(
        self, repository, system
    ):
        # Every caller (API, CLI) gets ids minted here -- and a caller's dict,
        # e.g. a module-level constant, isn't mutated along the way.
        layout = {"schema_version": 1, "elements": [{"type": "input", "name": "hp"}]}

        template = await repository.create(
            name="Fighter", system_id=system.id, layout=layout
        )

        stored = (await repository.get_draft(template.id)).layout
        assert re.fullmatch(r"[0-9a-f]{8}", stored["elements"][0]["id"])
        assert "id" not in layout["elements"][0]

    async def test_create_falls_back_to_the_default_layout(self, repository, system):
        template = await repository.create(name="Fighter", system_id=system.id)

        # Field ids are minted on top of the canned default -- same shape once
        # they're stripped back out.
        layout = (await repository.get_draft(template.id)).layout
        assert _strip_ids(layout) == default_template_layout()


class TestVersions:
    @pytest.fixture
    async def principal(self, create):
        return await create(ActivatedUserFactory)

    @pytest.fixture
    async def repository(self, db_session, principal, wrap_in_savepoint):
        return SheetTemplateRepository(db_session, principal=principal)

    @pytest.fixture
    async def template(self, repository, create):
        system = await create(SystemFactory, id="dnd5e")
        return await repository.create(
            name="Fighter", system_id=system.id, layout={"elements": ["v1"]}
        )

    async def test_publish_numbers_versions_sequentially(self, repository, template):
        first = await repository.publish(await repository.get_draft(template.id))
        second = await repository.publish(
            await repository.save_draft(template, layout={"elements": ["v2"]})
        )

        assert (first.number, second.number) == (1, 2)
        assert first.published_at is not None
        assert not first.is_draft

    async def test_get_latest_published_ignores_the_draft(self, repository, template):
        assert await repository.get_latest_published(template.id) is None

        published = await repository.publish(await repository.get_draft(template.id))
        assert (
            await repository.save_draft(template, layout={"elements": ["v2"]})
        ).is_draft

        assert (await repository.get_latest_published(template.id)).id == published.id

    async def test_get_published_is_scoped_to_the_template(self, repository, template):
        other = await repository.create(name="Wizard", system_id=template.system_id)
        await repository.publish(await repository.get_draft(other.id))
        published = await repository.publish(await repository.get_draft(template.id))

        assert (await repository.get_published(template.id, 1)).id == published.id
        assert await repository.get_published(template.id, 2) is None

    async def test_save_draft_updates_an_existing_draft_in_place(
        self, repository, template
    ):
        initial = await repository.get_draft(template.id)

        saved = await repository.save_draft(template, layout={"elements": ["v2"]})

        assert saved.id == initial.id
        assert saved.layout == {"elements": ["v2"]}

    async def test_published_versions_are_immutable(self, repository, template):
        published = await repository.publish(await repository.get_draft(template.id))

        with pytest.raises(ValueError):
            await repository.update_draft(published, layout={})
        with pytest.raises(ValueError):
            await repository.publish(published)

    async def test_get_version_still_works_after_the_template_is_deleted(
        self, repository, template
    ):
        published = await repository.publish(await repository.get_draft(template.id))

        await repository.delete(template)

        assert await repository.get(template.id) is None
        assert (await repository.get_version(published.id)).layout == {
            "elements": ["v1"]
        }


class TestListOrder:
    async def test_same_named_templates_page_in_id_order(
        self, create, db_session, wrap_in_savepoint
    ):
        principal = await create(ActivatedUserFactory)
        system = await create(SystemFactory, id="dnd5e")
        repository = SheetTemplateRepository(db_session, principal=principal)
        templates = [
            await repository.create(name="Fighter", system_id=system.id)
            for _ in range(5)
        ]
        # Updated newest first, so the rows' physical order isn't their id order.
        for template in reversed(templates):
            template.description = {"touched": True}
            await db_session.flush()

        pages = [await repository.get_all(page=page, limit=2) for page in (1, 2, 3)]

        assert [template.id for page in pages for template, _ in page] == [
            template.id for template in templates
        ]
