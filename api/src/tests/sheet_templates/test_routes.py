import re
from datetime import datetime

import pytest
from sqlalchemy import select
from sqlalchemy.orm import undefer

from app.configs import configs
from app.models import SheetTemplate, SheetTemplateFavorite, SheetTemplateVersion
from app.repositories import CharacterRepository, SheetTemplateRepository
from app.sheet_templates.defaults import default_template_layout
from tests.factories import ActivatedUserFactory, SystemFactory, prose_doc


def _strip_ids(node):
    """Recursively drop minted `id` keys, for comparing layouts by shape."""
    if isinstance(node, dict):
        return {k: _strip_ids(v) for k, v in node.items() if k != "id"}
    if isinstance(node, list):
        return [_strip_ids(item) for item in node]
    return node


class TestCreateSheetTemplate:
    @pytest.mark.parametrize(
        "body", [{}, {"name": None}, {"name": "  "}], ids=["missing", "null", "blank"]
    )
    async def test_requires_a_name(self, authed_client, body):
        client, _user = authed_client

        response = await client.post(
            "/sheet_templates/", json={**body, "system_id": "dnd5e"}
        )

        assert response.status_code == 422
        assert response.json()["errors"] == [
            {"field": "name", "code": "validation_error", "detail": "Name is required."}
        ]

    async def test_returns_404_when_system_missing(self, authed_client):
        client, _user = authed_client

        response = await client.post(
            "/sheet_templates/", json={"name": "Fighter", "system_id": "nope"}
        )

        assert response.status_code == 404
        assert response.json()["errors"][0]["code"] == "not_found"

    async def test_creates_template_for_authed_user(
        self, authed_client, create, db_session
    ):
        client, user = authed_client
        system = await create(SystemFactory, id="dnd5e")

        response = await client.post(
            "/sheet_templates/",
            # Padded name also asserts `name` runs through filtered_str().
            json={"name": "  Fighter  ", "system_id": system.id},
        )

        assert response.status_code == 200
        template_id = response.json()["id"]

        template = await db_session.get(SheetTemplate, template_id)
        assert template is not None
        assert template.creator_id == user.id
        assert template.name == "Fighter"
        assert template.system_id == system.id
        assert template.status == SheetTemplate.Status.PRIVATE

        # A new template starts as an unpublished draft holding the default layout.
        versions = list(
            await db_session.scalars(
                select(SheetTemplateVersion)
                .where(SheetTemplateVersion.sheet_template_id == template_id)
                .options(undefer(SheetTemplateVersion.layout))
            )
        )
        assert len(versions) == 1
        assert versions[0].is_draft
        assert versions[0].number is None
        # Field ids are minted on top of the canned default -- same shape once
        # they're stripped back out.
        assert _strip_ids(versions[0].layout) == default_template_layout()
        name_input = versions[0].layout["elements"][0]["content"][0]["content"][1]
        assert re.fullmatch(r"[0-9a-f]{8}", name_input["id"])


async def _make_template(db_session, creator, system, name="Sheet", *, status=None):
    template = await SheetTemplateRepository(db_session, principal=creator).create(
        name=name, system_id=system.id
    )
    if status is not None:
        template.status = status
        await db_session.flush()
    return template


async def _favorite(db_session, user, template):
    db_session.add(
        SheetTemplateFavorite(user_id=user.id, sheet_template_id=template.id)
    )
    await db_session.flush()


class TestGetMySheetTemplates:
    @pytest.fixture
    async def system(self, create):
        return await create(SystemFactory, id="dnd5e", name="D&D 5e")

    @pytest.fixture
    async def user(self, create):
        return await create(ActivatedUserFactory)

    @pytest.fixture
    async def other(self, create):
        return await create(ActivatedUserFactory)

    async def test_returns_only_the_callers_own_created_templates(
        self, client, system, user, other, db_session, auth_as
    ):
        mine = await _make_template(db_session, user, system, "Mine")
        await _make_template(db_session, other, system, "Theirs")
        auth_as(user)

        response = await client.get("/sheet_templates/my")

        assert response.status_code == 200
        assert response.json() == {
            "sheet_templates": [
                {
                    "id": mine.id,
                    "name": "Mine",
                    "creator": {"id": user.id, "username": user.username},
                    "system": {"id": "dnd5e", "name": "D&D 5e", "has_logo": False},
                    "description": None,
                    "status": "private",
                    "favorited": False,
                }
            ],
            "total": 1,
            "page": 1,
        }

    @pytest.mark.parametrize(
        "status", [SheetTemplate.Status.PUBLIC, SheetTemplate.Status.OFFICIAL]
    )
    async def test_includes_favorited_public_templates_from_other_creators(
        self, client, system, user, other, db_session, auth_as, status
    ):
        fav = await _make_template(db_session, other, system, "Borrowed", status=status)
        await _favorite(db_session, user, fav)
        auth_as(user)

        response = await client.get("/sheet_templates/my")

        body = response.json()
        assert [s["id"] for s in body["sheet_templates"]] == [fav.id]
        assert body["sheet_templates"][0]["favorited"] is True

    @pytest.mark.parametrize(
        "status", [SheetTemplate.Status.PRIVATE, SheetTemplate.Status.RETIRED]
    )
    async def test_excludes_favorites_that_are_no_longer_public(
        self, client, system, user, other, db_session, auth_as, status
    ):
        fav = await _make_template(db_session, other, system, "Pulled", status=status)
        await _favorite(db_session, user, fav)
        auth_as(user)

        response = await client.get("/sheet_templates/my")

        assert response.json()["sheet_templates"] == []

    async def test_a_favorited_own_template_appears_once(
        self, client, system, user, db_session, auth_as
    ):
        template = await _make_template(db_session, user, system, "Solo")
        await _favorite(db_session, user, template)
        auth_as(user)

        response = await client.get("/sheet_templates/my")

        body = response.json()
        assert [s["id"] for s in body["sheet_templates"]] == [template.id]
        assert body["sheet_templates"][0]["favorited"] is True
        assert body["total"] == 1

    async def test_orders_favorited_first_then_system_then_name(
        self, client, user, other, create, db_session, auth_as
    ):
        sys_a = await create(SystemFactory, id="zzz", sort_name="AAA System")
        sys_z = await create(SystemFactory, id="aaa", sort_name="ZZZ System")
        await _make_template(db_session, user, sys_a, "Alpha")
        await _make_template(db_session, user, sys_z, "Aardvark")
        fav_z = await _make_template(db_session, user, sys_z, "Yan")
        fav_a = await _make_template(db_session, user, sys_a, "Zoe")
        fav_z2 = await _make_template(db_session, user, sys_z, "Aaron")
        for template in (fav_z, fav_a, fav_z2):
            await _favorite(db_session, user, template)
        auth_as(user)

        response = await client.get("/sheet_templates/my")

        body = response.json()
        assert [(s["name"], s["favorited"]) for s in body["sheet_templates"]] == [
            ("Zoe", True),
            ("Aaron", True),
            ("Yan", True),
            ("Alpha", False),
            ("Aardvark", False),
        ]
        assert body["total"] == 5

    async def test_other_users_favorites_do_not_affect_the_order(
        self, client, system, user, other, db_session, auth_as
    ):
        await _make_template(db_session, user, system, "Alpha")
        later = await _make_template(db_session, user, system, "Zed")
        await _favorite(db_session, other, later)
        auth_as(user)

        response = await client.get("/sheet_templates/my")

        assert [
            (s["name"], s["favorited"]) for s in response.json()["sheet_templates"]
        ] == [
            ("Alpha", False),
            ("Zed", False),
        ]

    async def test_filters_by_search(self, client, system, user, db_session, auth_as):
        await _make_template(db_session, user, system, "Fighter")
        await _make_template(db_session, user, system, "Wizard")
        auth_as(user)

        response = await client.get("/sheet_templates/my", params={"search": "FIGH"})

        body = response.json()
        assert [s["name"] for s in body["sheet_templates"]] == ["Fighter"]
        assert body["total"] == 1

    async def test_filters_by_system(
        self, client, system, user, create, db_session, auth_as
    ):
        pf2e = await create(SystemFactory, id="pf2e", name="Pathfinder 2e")
        await _make_template(db_session, user, system, "Fighter")
        await _make_template(db_session, user, pf2e, "Champion")
        auth_as(user)

        response = await client.get("/sheet_templates/my", params={"system_id": "pf2e"})

        assert [s["name"] for s in response.json()["sheet_templates"]] == ["Champion"]

    async def test_paginates_results(self, client, system, user, db_session, auth_as):
        per_page = configs.PAGINATE_PER_PAGE
        for i in range(per_page + 1):
            await _make_template(db_session, user, system, f"Sheet {i:03}")
        auth_as(user)

        first = (await client.get("/sheet_templates/my")).json()
        second = (await client.get("/sheet_templates/my", params={"page": 2})).json()

        assert first["total"] == per_page + 1
        assert first["page"] == 1
        assert len(first["sheet_templates"]) == per_page
        assert second["page"] == 2
        assert len(second["sheet_templates"]) == 1

    async def test_paginate_false_returns_every_match(
        self, client, system, user, db_session, auth_as
    ):
        per_page = configs.PAGINATE_PER_PAGE
        for i in range(per_page + 1):
            await _make_template(db_session, user, system, f"Sheet {i:03}")
        auth_as(user)

        response = await client.get("/sheet_templates/my", params={"paginate": False})

        assert len(response.json()["sheet_templates"]) == per_page + 1

    async def test_published_only_leaves_out_never_published_templates(
        self, client, system, user, db_session, auth_as
    ):
        repository = SheetTemplateRepository(db_session, principal=user)
        published = await repository.create(
            name="Published", system_id=system.id, layout=VALID_LAYOUT
        )
        await repository.publish(await repository.get_draft(published.id))
        # A draft open on top of a published version doesn't hide it.
        await repository.save_draft(published, layout=_add_input_field(VALID_LAYOUT))
        await _make_template(db_session, user, system, "Never published")
        auth_as(user)

        response = await client.get(
            "/sheet_templates/my", params={"published_only": True}
        )

        body = response.json()
        assert [s["name"] for s in body["sheet_templates"]] == ["Published"]
        assert body["total"] == 1

    async def test_page_below_one_is_clamped(
        self, client, system, user, db_session, auth_as
    ):
        await _make_template(db_session, user, system, "Only")
        auth_as(user)

        response = await client.get("/sheet_templates/my", params={"page": 0})

        body = response.json()
        assert body["page"] == 1
        assert len(body["sheet_templates"]) == 1


class TestGetMySheetTemplateSystems:
    @pytest.fixture
    async def user(self, create):
        return await create(ActivatedUserFactory)

    @pytest.fixture
    async def other(self, create):
        return await create(ActivatedUserFactory)

    async def test_lists_each_system_of_owned_and_favorited_templates_once(
        self, client, create, user, other, db_session, auth_as
    ):
        dnd = await create(SystemFactory, id="dnd5e", name="D&D 5e", sort_name="DnD")
        pf2e = await create(
            SystemFactory, id="pf2e", name="Pathfinder 2e", sort_name="Pathfinder"
        )
        fate = await create(SystemFactory, id="fate", name="Fate", sort_name="Fate")
        await _make_template(db_session, user, pf2e, "Champion")
        await _make_template(db_session, user, pf2e, "Fighter")
        borrowed = await _make_template(
            db_session, other, dnd, "Borrowed", status=SheetTemplate.Status.PUBLIC
        )
        await _favorite(db_session, user, borrowed)
        # Someone else's template the user hasn't favorited isn't theirs to pick.
        await _make_template(
            db_session, other, fate, "Unrelated", status=SheetTemplate.Status.PUBLIC
        )
        auth_as(user)

        response = await client.get("/sheet_templates/my/systems")

        assert response.status_code == 200
        assert response.json() == {
            "systems": [
                {"id": "dnd5e", "name": "D&D 5e", "has_logo": False},
                {"id": "pf2e", "name": "Pathfinder 2e", "has_logo": False},
            ]
        }

    async def test_published_only_leaves_out_systems_with_only_unpublished_templates(
        self, client, create, user, db_session, auth_as
    ):
        dnd = await create(SystemFactory, id="dnd5e")
        pf2e = await create(SystemFactory, id="pf2e")
        repository = SheetTemplateRepository(db_session, principal=user)
        published = await repository.create(
            name="Published", system_id=dnd.id, layout=VALID_LAYOUT
        )
        await repository.publish(await repository.get_draft(published.id))
        await _make_template(db_session, user, pf2e, "Never published")
        auth_as(user)

        response = await client.get(
            "/sheet_templates/my/systems", params={"published_only": True}
        )

        assert [s["id"] for s in response.json()["systems"]] == ["dnd5e"]

    async def test_leaves_out_systems_whose_only_template_was_deleted(
        self, client, create, user, db_session, auth_as
    ):
        dnd = await create(SystemFactory, id="dnd5e")
        repository = SheetTemplateRepository(db_session, principal=user)
        await repository.delete(await _make_template(db_session, user, dnd))
        auth_as(user)

        response = await client.get("/sheet_templates/my/systems")

        assert response.json()["systems"] == []


class TestGetSheetTemplateLibrary:
    @pytest.fixture
    async def system(self, create):
        return await create(SystemFactory, id="dnd5e", name="D&D 5e")

    @pytest.fixture
    async def viewer(self, create):
        return await create(ActivatedUserFactory)

    @pytest.fixture
    async def creator(self, create):
        return await create(ActivatedUserFactory)

    async def test_returns_the_expected_shape_with_status(
        self, client, system, viewer, creator, db_session, auth_as
    ):
        template = await _make_template(
            db_session,
            creator,
            system,
            "Fighter",
            status=SheetTemplate.Status.OFFICIAL,
        )
        auth_as(viewer)

        response = await client.get("/sheet_templates/library")

        assert response.status_code == 200
        assert response.json() == {
            "sheet_templates": [
                {
                    "id": template.id,
                    "name": "Fighter",
                    "system": {"id": "dnd5e", "name": "D&D 5e", "has_logo": False},
                    "creator": {"id": creator.id, "username": creator.username},
                    "description": None,
                    "status": "official",
                    "favorited": False,
                }
            ],
            "total": 1,
            "page": 1,
        }

    async def test_includes_public_and_official_but_not_private_or_retired(
        self, client, system, viewer, creator, db_session, auth_as
    ):
        Status = SheetTemplate.Status
        public = await _make_template(
            db_session, creator, system, "A", status=Status.PUBLIC
        )
        official = await _make_template(
            db_session, creator, system, "B", status=Status.OFFICIAL
        )
        await _make_template(db_session, creator, system, "C", status=Status.PRIVATE)
        await _make_template(db_session, creator, system, "D", status=Status.RETIRED)
        auth_as(viewer)

        response = await client.get("/sheet_templates/library")

        body = response.json()
        assert {s["id"]: s["status"] for s in body["sheet_templates"]} == {
            public.id: "public",
            official.id: "official",
        }
        assert body["total"] == 2

    async def test_excludes_the_viewers_own_templates(
        self, client, system, viewer, db_session, auth_as
    ):
        await _make_template(
            db_session, viewer, system, "Mine", status=SheetTemplate.Status.PUBLIC
        )
        auth_as(viewer)

        response = await client.get("/sheet_templates/library")

        assert response.json()["sheet_templates"] == []

    async def test_marks_only_templates_favorited_by_the_viewer(
        self, client, system, viewer, creator, create, db_session, auth_as
    ):
        Status = SheetTemplate.Status
        other = await create(ActivatedUserFactory)
        mine = await _make_template(
            db_session, creator, system, "A", status=Status.PUBLIC
        )
        theirs = await _make_template(
            db_session, creator, system, "B", status=Status.PUBLIC
        )
        await _favorite(db_session, viewer, mine)
        await _favorite(db_session, other, theirs)
        auth_as(viewer)

        response = await client.get("/sheet_templates/library")

        body = response.json()
        assert {s["id"]: s["favorited"] for s in body["sheet_templates"]} == {
            mine.id: True,
            theirs.id: False,
        }
        assert body["total"] == 2

    async def test_filters_by_search(
        self, client, system, viewer, creator, db_session, auth_as
    ):
        Status = SheetTemplate.Status
        await _make_template(
            db_session, creator, system, "Fighter", status=Status.PUBLIC
        )
        await _make_template(
            db_session, creator, system, "Wizard", status=Status.PUBLIC
        )
        auth_as(viewer)

        response = await client.get(
            "/sheet_templates/library", params={"search": "wiz"}
        )

        assert [s["name"] for s in response.json()["sheet_templates"]] == ["Wizard"]

    async def test_filters_by_multiple_systems(
        self, client, system, viewer, creator, create, db_session, auth_as
    ):
        Status = SheetTemplate.Status
        pf2e = await create(SystemFactory, id="pf2e", name="Pathfinder 2e")
        coc = await create(SystemFactory, id="coc", name="Call of Cthulhu")
        await _make_template(
            db_session, creator, system, "Fighter", status=Status.PUBLIC
        )
        await _make_template(
            db_session, creator, pf2e, "Champion", status=Status.PUBLIC
        )
        await _make_template(
            db_session, creator, coc, "Investigator", status=Status.PUBLIC
        )
        auth_as(viewer)

        response = await client.get(
            "/sheet_templates/library", params={"systems": ["dnd5e", "pf2e"]}
        )

        body = response.json()
        assert sorted(s["name"] for s in body["sheet_templates"]) == [
            "Champion",
            "Fighter",
        ]
        assert body["total"] == 2

    async def test_paginates_results(
        self, client, system, viewer, creator, db_session, auth_as
    ):
        per_page = configs.PAGINATE_PER_PAGE
        for i in range(per_page + 1):
            await _make_template(
                db_session,
                creator,
                system,
                f"Sheet {i:03}",
                status=SheetTemplate.Status.PUBLIC,
            )
        auth_as(viewer)

        first = (await client.get("/sheet_templates/library")).json()
        second = (
            await client.get("/sheet_templates/library", params={"page": 2})
        ).json()

        assert first["total"] == per_page + 1
        assert len(first["sheet_templates"]) == per_page
        assert second["page"] == 2
        assert len(second["sheet_templates"]) == 1

    async def test_page_below_one_is_clamped(
        self, client, system, viewer, creator, db_session, auth_as
    ):
        await _make_template(
            db_session, creator, system, "Only", status=SheetTemplate.Status.PUBLIC
        )
        auth_as(viewer)

        response = await client.get("/sheet_templates/library", params={"page": 0})

        body = response.json()
        assert body["page"] == 1
        assert len(body["sheet_templates"]) == 1


class TestDeleteSheetTemplate:
    @pytest.fixture
    async def creator(self, create):
        return await create(ActivatedUserFactory)

    @pytest.fixture
    async def template(self, creator, create, db_session, wrap_in_savepoint):
        system = await create(SystemFactory, id="dnd5e")
        return await _make_template(db_session, creator, system, "Fighter")

    async def test_soft_deletes_and_clears_favorites(
        self, client, template, creator, create, db_session, auth_as
    ):
        fan = await create(ActivatedUserFactory)
        await _favorite(db_session, fan, template)
        await _favorite(db_session, creator, template)
        auth_as(creator)

        response = await client.delete(f"/sheet_templates/{template.id}")

        assert response.status_code == 204
        row = await db_session.scalar(
            select(SheetTemplate)
            .where(SheetTemplate.id == template.id)
            .execution_options(skip_filter=True, populate_existing=True)
        )
        assert row is not None
        assert row.deleted is not None
        favorites = await db_session.scalars(
            select(SheetTemplateFavorite).where(
                SheetTemplateFavorite.sheet_template_id == template.id
            )
        )
        assert favorites.all() == []


class TestRestoreSheetTemplate:
    @pytest.fixture
    async def creator(self, create):
        return await create(ActivatedUserFactory)

    @pytest.fixture
    async def template(self, creator, create, db_session, wrap_in_savepoint):
        """A deleted template published as v1."""
        system = await create(SystemFactory, id="dnd5e")
        repository = SheetTemplateRepository(db_session, principal=creator)
        template = await repository.create(
            name="Fighter", system_id=system.id, layout=VALID_LAYOUT
        )
        await repository.publish(await repository.get_draft(template.id))
        await repository.delete(template)
        return template

    async def test_returns_404_when_missing(self, authed_client):
        client, _user = authed_client

        response = await client.post("/sheet_templates/999999/restore")

        assert response.status_code == 404

    async def test_hides_a_deleted_template_from_non_creators(
        self, client, template, create, db_session, auth_as
    ):
        auth_as(await create(ActivatedUserFactory))

        response = await client.post(f"/sheet_templates/{template.id}/restore")

        assert response.status_code == 404
        await db_session.refresh(template, ["deleted"])
        assert template.deleted is not None

    async def test_forbids_non_creators_on_a_template_that_isnt_deleted(
        self, client, template, creator, create, db_session, auth_as
    ):
        await SheetTemplateRepository(db_session, principal=creator).restore(template)
        auth_as(await create(ActivatedUserFactory))

        response = await client.post(f"/sheet_templates/{template.id}/restore")

        assert response.status_code == 403

    async def test_conflicts_when_the_template_isnt_deleted(
        self, client, template, creator, db_session, auth_as
    ):
        await SheetTemplateRepository(db_session, principal=creator).restore(template)
        auth_as(creator)

        response = await client.post(f"/sheet_templates/{template.id}/restore")

        assert response.status_code == 409

    async def test_restores_the_template_with_its_versions(
        self, client, template, creator, db_session, auth_as
    ):
        auth_as(creator)

        response = await client.post(f"/sheet_templates/{template.id}/restore")

        assert response.status_code == 204
        await db_session.refresh(template, ["deleted"])
        assert template.deleted is None
        restored = await client.get(f"/sheet_templates/{template.id}")
        assert restored.status_code == 200
        assert restored.json()["version_number"] == 1


class TestToggleSheetTemplateFavorite:
    @pytest.fixture
    async def creator(self, create):
        return await create(ActivatedUserFactory)

    @pytest.fixture
    async def viewer(self, create):
        return await create(ActivatedUserFactory)

    @pytest.fixture
    async def template(self, creator, create, db_session, wrap_in_savepoint):
        system = await create(SystemFactory, id="dnd5e")
        return await _make_template(db_session, creator, system, "Fighter")

    @staticmethod
    async def _favorite_user_ids(db_session, template):
        rows = await db_session.scalars(
            select(SheetTemplateFavorite.user_id).where(
                SheetTemplateFavorite.sheet_template_id == template.id
            )
        )
        return set(rows)

    async def test_creator_can_favorite_their_own_private_template(
        self, client, template, creator, db_session, auth_as
    ):
        auth_as(creator)

        response = await client.patch(f"/sheet_templates/{template.id}/toggle_favorite")

        assert response.status_code == 200
        assert response.json() == {"favorited": True}
        assert await self._favorite_user_ids(db_session, template) == {creator.id}

    async def test_toggles_on_and_off_for_a_public_template(
        self, client, template, creator, viewer, db_session, auth_as
    ):
        template.status = SheetTemplate.Status.PUBLIC
        await db_session.flush()
        # Only the viewer's own favorite is toggled; the creator's survives.
        await _favorite(db_session, creator, template)
        auth_as(viewer)

        on = await client.patch(f"/sheet_templates/{template.id}/toggle_favorite")
        assert on.json() == {"favorited": True}
        assert await self._favorite_user_ids(db_session, template) == {
            creator.id,
            viewer.id,
        }

        off = await client.patch(f"/sheet_templates/{template.id}/toggle_favorite")
        assert off.json() == {"favorited": False}
        assert await self._favorite_user_ids(db_session, template) == {creator.id}


class TestGetSheetTemplate:
    @pytest.fixture
    async def creator(self, create):
        return await create(ActivatedUserFactory)

    @pytest.fixture
    async def template(self, creator, create, db_session, wrap_in_savepoint):
        system = await create(SystemFactory, id="dnd5e", name="D&D 5e")
        repository = SheetTemplateRepository(db_session, principal=creator)
        template = await repository.create(
            name="Fighter",
            system_id=system.id,
            layout={
                "schema_version": 1,
                "elements": [{"type": "header", "text": "Combat"}],
            },
        )
        await repository.publish(await repository.get_draft(template.id))
        return template

    @pytest.fixture
    async def version(self, template, creator, db_session):
        repository = SheetTemplateRepository(db_session, principal=creator)
        return await repository.get_latest_published(template.id)

    async def test_returns_404_when_template_missing(self, authed_client):
        client, _user = authed_client

        response = await client.get("/sheet_templates/999999")

        assert response.status_code == 404
        assert response.json()["errors"][0]["code"] == "not_found"

    @pytest.fixture
    async def unpublished_template(self, creator, create, db_session):
        system = await create(SystemFactory, id="pf2e")
        return await SheetTemplateRepository(db_session, principal=creator).create(
            name="Wip", system_id=system.id
        )

    @pytest.fixture
    async def template_with_draft(self, template, creator, db_session):
        repository = SheetTemplateRepository(db_session, principal=creator)
        await repository.save_draft(
            template, layout={"schema_version": 1, "elements": []}
        )
        return template

    async def test_returns_the_draft_of_an_unpublished_template_to_the_creator(
        self, client, unpublished_template, creator, auth_as
    ):
        auth_as(creator)

        response = await client.get(f"/sheet_templates/{unpublished_template.id}")

        assert response.status_code == 200
        assert response.json()["is_draft"] is True
        assert response.json()["version_number"] is None
        assert response.json()["latest_version_number"] is None
        # Nothing published to drop fields from.
        assert response.json()["removed_fields"] == []

    async def test_returns_404_for_an_unpublished_template_to_non_creators(
        self, client, unpublished_template, create, db_session, auth_as
    ):
        unpublished_template.status = SheetTemplate.Status.PUBLIC
        await db_session.flush()
        auth_as(await create(ActivatedUserFactory))

        response = await client.get(f"/sheet_templates/{unpublished_template.id}")

        assert response.status_code == 404

    async def test_returns_the_draft_over_the_published_version_to_the_creator(
        self, client, template_with_draft, creator, auth_as
    ):
        auth_as(creator)

        response = await client.get(f"/sheet_templates/{template_with_draft.id}")

        assert response.status_code == 200
        assert response.json()["is_draft"] is True
        assert response.json()["layout"]["elements"] == []
        # So the draft can be shown as the upcoming v2.
        assert response.json()["latest_version_number"] == 1

    async def test_forbids_non_creators_on_a_template_that_is_not_public(
        self, client, template, create, db_session, auth_as
    ):
        template.status = SheetTemplate.Status.PRIVATE
        await db_session.flush()
        auth_as(await create(ActivatedUserFactory))

        response = await client.get(f"/sheet_templates/{template.id}")

        assert response.status_code == 403

    async def test_returns_the_latest_published_version_to_non_creators(
        self, client, template_with_draft, create, db_session, auth_as
    ):
        template_with_draft.status = SheetTemplate.Status.PUBLIC
        await db_session.flush()
        auth_as(await create(ActivatedUserFactory))

        response = await client.get(f"/sheet_templates/{template_with_draft.id}")

        assert response.status_code == 200
        assert response.json()["is_draft"] is False
        assert response.json()["layout"]["elements"] == [
            {"type": "header", "text": "Combat"}
        ]

    async def test_returns_the_serialized_template(
        self, client, template, version, creator, auth_as
    ):
        # `template` was published with no draft since, so this also covers the
        # creator falling back to the latest published version.
        auth_as(creator)

        response = await client.get(f"/sheet_templates/{template.id}")

        assert response.status_code == 200
        assert response.json() == {
            "id": template.id,
            "creator": {"id": creator.id, "username": creator.username},
            "forked_from_id": None,
            "name": "Fighter",
            "system": {"id": "dnd5e", "name": "D&D 5e", "has_logo": False},
            "description": None,
            "version_id": version.id,
            "version_number": 1,
            "latest_version_number": 1,
            "is_draft": False,
            "changelog": None,
            "layout": {
                "schema_version": 1,
                "elements": [{"type": "header", "text": "Combat"}],
            },
            "status": "private",
            "removed_fields": [],
            "favorited": False,
        }

    async def test_marks_whether_the_viewer_favorited_it(
        self, client, template, create, db_session, auth_as
    ):
        template.status = SheetTemplate.Status.PUBLIC
        await db_session.flush()
        viewer = await create(ActivatedUserFactory)
        other = await create(ActivatedUserFactory)
        await SheetTemplateRepository(db_session, principal=other).toggle_favorite(
            template
        )
        auth_as(viewer)

        before = await client.get(f"/sheet_templates/{template.id}")
        await SheetTemplateRepository(db_session, principal=viewer).toggle_favorite(
            template
        )
        after = await client.get(f"/sheet_templates/{template.id}")

        # Another user's favorite doesn't count for the viewer.
        assert before.json()["favorited"] is False
        assert after.json()["favorited"] is True

    async def test_version_returns_that_published_version(
        self, client, template_with_draft, creator, create, db_session, auth_as
    ):
        repository = SheetTemplateRepository(db_session, principal=creator)
        await repository.publish(await repository.get_draft(template_with_draft.id))
        template_with_draft.status = SheetTemplate.Status.PUBLIC
        await db_session.flush()
        auth_as(await create(ActivatedUserFactory))

        response = await client.get(
            f"/sheet_templates/{template_with_draft.id}?version=1"
        )

        assert response.status_code == 200
        assert response.json()["version_number"] == 1
        assert response.json()["layout"]["elements"] == [
            {"type": "header", "text": "Combat"}
        ]

    async def test_version_returns_404_when_the_number_does_not_exist(
        self, client, template, creator, auth_as
    ):
        auth_as(creator)

        response = await client.get(f"/sheet_templates/{template.id}?version=2")

        assert response.status_code == 404
        assert response.json()["errors"][0]["detail"] == "Template version not found"

    async def test_version_draft_returns_the_draft_to_the_creator(
        self, client, template_with_draft, creator, auth_as
    ):
        auth_as(creator)

        response = await client.get(
            f"/sheet_templates/{template_with_draft.id}?version=draft"
        )

        assert response.status_code == 200
        assert response.json()["is_draft"] is True
        assert response.json()["layout"]["elements"] == []

    async def test_version_draft_returns_404_when_the_creator_has_no_draft(
        self, client, template, creator, auth_as
    ):
        auth_as(creator)

        response = await client.get(f"/sheet_templates/{template.id}?version=draft")

        assert response.status_code == 404
        assert response.json()["errors"][0]["detail"] == "Template has no draft"

    async def test_version_draft_is_forbidden_to_non_creators(
        self, client, template, create, db_session, auth_as
    ):
        # `template` has no draft: a 403 rather than a 404 shows the permission
        # check runs first, so non-creators can't probe whether a draft exists.
        # Public, so the 403 comes from the draft gate, not the status gate.
        template.status = SheetTemplate.Status.PUBLIC
        await db_session.flush()
        auth_as(await create(ActivatedUserFactory))

        response = await client.get(f"/sheet_templates/{template.id}?version=draft")

        assert response.status_code == 403


class TestUpdateSheetTemplate:
    async def test_requires_a_name(self, authed_client):
        client, _user = authed_client

        response = await client.patch("/sheet_templates/1", json={"name": " "})

        assert response.status_code == 422
        assert response.json()["errors"][0]["detail"] == "Name is required."

    @pytest.fixture
    async def creator(self, create):
        return await create(ActivatedUserFactory)

    @pytest.fixture
    async def template(self, creator, create, db_session, wrap_in_savepoint):
        system = await create(SystemFactory, id="dnd5e")
        repository = SheetTemplateRepository(db_session, principal=creator)
        return await repository.create(
            name="Fighter",
            system_id=system.id,
            layout={"schema_version": 1, "elements": []},
        )

    async def test_returns_404_when_template_missing(self, authed_client):
        client, _user = authed_client

        response = await client.patch(
            "/sheet_templates/999999",
            json={"name": "Fighter", "layout": {"elements": []}},
        )

        assert response.status_code == 404

    async def test_forbids_non_creator(self, client, template, create, auth_as):
        other = await create(ActivatedUserFactory)
        auth_as(other)

        response = await client.patch(
            f"/sheet_templates/{template.id}",
            json={"name": "Fighter", "layout": {"elements": []}},
        )

        assert response.status_code == 403
        assert response.json()["errors"][0]["code"] == "forbidden"

    async def test_creator_saves_the_layout(
        self, client, template, creator, db_session, auth_as
    ):
        auth_as(creator)
        new_layout = {
            "schema_version": 1,
            "elements": [{"type": "header", "text": "Combat"}],
        }
        description = prose_doc("A front-line martial build.")
        changelog = prose_doc("Added a combat section.")

        response = await client.patch(
            f"/sheet_templates/{template.id}",
            json={
                "name": "Battle-Ready Fighter",
                "description": description,
                "layout": new_layout,
                "changelog": changelog,
            },
        )

        assert response.status_code == 200
        assert response.json()["layout"] == new_layout
        assert response.json()["is_draft"] is True
        assert response.json()["name"] == "Battle-Ready Fighter"
        assert response.json()["description"] == description
        assert response.json()["changelog"] == changelog

        draft = await SheetTemplateRepository(db_session, principal=creator).get_draft(
            template.id
        )
        assert draft.layout == new_layout
        assert draft.changelog == changelog
        await db_session.refresh(template)
        assert template.name == "Battle-Ready Fighter"
        assert template.description == description

    async def test_omitting_optional_fields_clears_them(
        self, client, template, creator, auth_as
    ):
        auth_as(creator)
        layout = {"schema_version": 1, "elements": []}
        first = await client.patch(
            f"/sheet_templates/{template.id}",
            json={
                "name": "Fighter",
                "description": prose_doc("A front-line martial build."),
                "layout": layout,
                "changelog": prose_doc("Added a combat section."),
            },
        )
        assert first.status_code == 200

        response = await client.patch(
            f"/sheet_templates/{template.id}",
            json={"name": "Fighter", "layout": layout},
        )

        assert response.status_code == 200
        assert response.json()["changelog"] is None
        assert response.json()["description"] is None

    async def test_editing_a_published_template_leaves_the_published_layout_alone(
        self, client, template, creator, db_session, auth_as
    ):
        repository = SheetTemplateRepository(db_session, principal=creator)
        published = await repository.publish(await repository.get_draft(template.id))
        auth_as(creator)
        new_layout = {
            "schema_version": 1,
            "elements": [{"type": "header", "text": "Combat"}],
        }
        changelog = prose_doc("Added a combat header.")

        response = await client.patch(
            f"/sheet_templates/{template.id}",
            json={"name": "Fighter", "layout": new_layout, "changelog": changelog},
        )

        assert response.status_code == 200
        assert response.json()["version_id"] != published.id
        await db_session.refresh(published, ["layout"])
        assert published.layout == {"schema_version": 1, "elements": []}
        assert published.changelog is None
        draft = await repository.get_draft(template.id)
        assert draft.layout == new_layout
        assert draft.changelog == changelog

    async def test_saving_the_published_layout_unchanged_starts_no_draft(
        self, client, template, creator, db_session, auth_as
    ):
        repository = SheetTemplateRepository(db_session, principal=creator)
        published = await repository.publish(await repository.get_draft(template.id))
        auth_as(creator)

        response = await client.patch(
            f"/sheet_templates/{template.id}",
            json={
                "name": "Renamed",
                "layout": {"schema_version": 1, "elements": []},
                "changelog": prose_doc("Nothing changed."),
            },
        )

        assert response.status_code == 200
        assert response.json()["version_id"] == published.id
        assert response.json()["is_draft"] is False
        # Name/description aren't versioned, so they still save.
        assert response.json()["name"] == "Renamed"
        assert await repository.get_draft(template.id) is None
        # The changelog belongs to a draft, and none was started.
        await db_session.refresh(published)
        assert published.changelog is None

    async def test_rejects_a_layout_off_the_template_profile(
        self, client, template, creator, db_session, auth_as
    ):
        auth_as(creator)

        response = await client.patch(
            f"/sheet_templates/{template.id}",
            json={
                "name": "Renamed",
                "description": prose_doc("Should not be saved."),
                "layout": {"schema_version": 1, "elements": [{"type": "bogus"}]},
            },
        )

        assert response.status_code == 400
        assert response.json()["errors"][0]["code"] == "validation_error"

        draft = await SheetTemplateRepository(db_session, principal=creator).get_draft(
            template.id
        )
        assert draft.layout == {"schema_version": 1, "elements": []}
        await db_session.refresh(template)
        assert template.name == "Fighter"
        assert template.description is None

    async def test_mints_a_blank_field_id(self, client, template, creator, auth_as):
        auth_as(creator)

        response = await client.patch(
            f"/sheet_templates/{template.id}",
            json={
                "name": "Fighter",
                "layout": {
                    "schema_version": 1,
                    "elements": [
                        {"type": "input", "name": "hp"},
                        {"type": "input", "name": "mp", "id": "custom-id"},
                    ],
                },
            },
        )

        assert response.status_code == 200
        elements = response.json()["layout"]["elements"]
        assert re.fullmatch(r"[0-9a-f]{8}", elements[0]["id"])
        # An id already on an element is kept.
        assert elements[1]["id"] == "custom-id"


VALID_LAYOUT = {
    "schema_version": 1,
    "elements": [
        {
            "type": "section",
            "content": [
                {"type": "input", "name": "name"},
                {"type": "textarea", "name": "notes"},
            ],
        }
    ],
}


def _add_input_field(layout):
    """A copy of `layout` (ids and all) with one new `input` appended -- a
    genuine change."""
    return {
        **layout,
        "elements": [*layout["elements"], {"type": "input", "name": "hp"}],
    }


class TestPublishSheetTemplate:
    @pytest.fixture
    async def creator(self, create):
        return await create(ActivatedUserFactory)

    @pytest.fixture
    async def template(self, creator, create, db_session, wrap_in_savepoint):
        system = await create(SystemFactory, id="dnd5e")
        repository = SheetTemplateRepository(db_session, principal=creator)
        return await repository.create(
            name="Fighter", system_id=system.id, layout=VALID_LAYOUT
        )

    async def test_publishes_the_draft_as_version_one(
        self, client, template, creator, db_session, auth_as
    ):
        auth_as(creator)
        changelog = prose_doc("First release")
        await client.patch(
            f"/sheet_templates/{template.id}",
            json={"name": "Fighter", "layout": VALID_LAYOUT, "changelog": changelog},
        )

        response = await client.post(f"/sheet_templates/{template.id}/publish")

        assert response.status_code == 200
        assert response.json()["version_number"] == 1
        assert response.json()["latest_version_number"] == 1
        assert response.json()["is_draft"] is False
        assert response.json()["changelog"] == changelog
        repository = SheetTemplateRepository(db_session, principal=creator)
        version = await repository.get_latest_published(template.id)
        assert version.changelog == changelog
        assert await repository.get_draft(template.id) is None

    async def test_conflicts_when_there_is_no_draft(
        self, client, template, creator, auth_as
    ):
        auth_as(creator)
        await client.post(f"/sheet_templates/{template.id}/publish", json={})

        response = await client.post(f"/sheet_templates/{template.id}/publish", json={})

        assert response.status_code == 409

    async def test_a_draft_matching_the_published_version_is_discarded(
        self, client, template, creator, db_session, auth_as
    ):
        auth_as(creator)
        first = await client.post(f"/sheet_templates/{template.id}/publish", json={})
        published_layout = first.json()["layout"]
        # Edit, then revert: the draft survives the revert, holding exactly
        # the published layout.
        await client.patch(
            f"/sheet_templates/{template.id}",
            json={"name": "Fighter", "layout": _add_input_field(published_layout)},
        )
        await client.patch(
            f"/sheet_templates/{template.id}",
            json={"name": "Fighter", "layout": published_layout},
        )
        repository = SheetTemplateRepository(db_session, principal=creator)
        assert await repository.get_draft(template.id) is not None

        response = await client.post(f"/sheet_templates/{template.id}/publish", json={})

        assert response.status_code == 200
        assert response.json()["version_id"] == first.json()["version_id"]
        assert response.json()["version_number"] == 1
        assert response.json()["added_field_ids"] == []
        assert response.json()["removed_field_ids"] == []
        assert await repository.get_draft(template.id) is None

    async def test_rejects_a_draft_missing_the_required_fields(
        self, client, template, creator, db_session, auth_as
    ):
        auth_as(creator)
        await client.patch(
            f"/sheet_templates/{template.id}",
            json={"name": "Fighter", "layout": {"schema_version": 1, "elements": []}},
        )

        response = await client.post(f"/sheet_templates/{template.id}/publish", json={})

        assert response.status_code == 400
        assert response.json()["errors"][0]["code"] == "validation_error"
        repository = SheetTemplateRepository(db_session, principal=creator)
        assert await repository.get_latest_published(template.id) is None
        assert (await repository.get_draft(template.id)).is_draft

    async def test_the_deepest_layout_a_save_allows_survives_publishing(
        self, client, template, creator, auth_as
    ):
        auth_as(creator)
        formula = {"ref": "name"}
        # 200 levels of JSON, counting the layout, its elements, and the node.
        for _ in range(98):
            formula = {"op": "neg", "args": [formula]}
        layout = _layout_with({"type": "text", "name": "deep", "formula": formula})

        saved = await client.patch(
            f"/sheet_templates/{template.id}",
            json={"name": "Fighter", "layout": layout},
        )
        draft = await client.get(f"/sheet_templates/{template.id}")
        published = await client.post(f"/sheet_templates/{template.id}/publish")
        fetched = await client.get(f"/sheet_templates/{template.id}")

        for response in (saved, draft, published, fetched):
            assert response.status_code == 200
        assert _strip_ids(fetched.json()["layout"]) == layout

    async def test_rejects_a_draft_with_an_unresolved_ref(
        self, client, template, creator, db_session, auth_as
    ):
        auth_as(creator)
        await client.patch(
            f"/sheet_templates/{template.id}",
            json={
                "name": "Fighter",
                "layout": _layout_with(
                    {"type": "text", "name": "total", "formula": {"ref": "nope"}}
                ),
            },
        )

        response = await client.post(f"/sheet_templates/{template.id}/publish", json={})

        assert response.status_code == 400
        assert "Ref 'nope'" in response.json()["errors"][0]["detail"]
        repository = SheetTemplateRepository(db_session, principal=creator)
        assert await repository.get_latest_published(template.id) is None

    async def test_rejects_a_field_whose_type_changed_under_the_same_id(
        self, client, template, creator, db_session, auth_as
    ):
        auth_as(creator)
        await client.patch(
            f"/sheet_templates/{template.id}",
            json={"name": "Fighter", "layout": _add_input_field(VALID_LAYOUT)},
        )
        first = await client.post(f"/sheet_templates/{template.id}/publish")
        section, hp = first.json()["layout"]["elements"]
        await client.patch(
            f"/sheet_templates/{template.id}",
            json={
                "name": "Fighter",
                "layout": {
                    **first.json()["layout"],
                    "elements": [section, {**hp, "type": "checkbox"}],
                },
            },
        )

        response = await client.post(f"/sheet_templates/{template.id}/publish")

        assert response.status_code == 400
        assert "changed from" in response.json()["errors"][0]["detail"]
        repository = SheetTemplateRepository(db_session, principal=creator)
        assert (await repository.get_latest_published(template.id)).number == 1
        assert await repository.get_draft(template.id) is not None


class TestUpdateSheetTemplateStatus:
    @pytest.fixture
    async def creator(self, create):
        return await create(ActivatedUserFactory)

    @pytest.fixture
    async def template(self, creator, create, db_session, wrap_in_savepoint):
        system = await create(SystemFactory, id="dnd5e")
        repository = SheetTemplateRepository(db_session, principal=creator)
        return await repository.create(
            name="Fighter", system_id=system.id, layout=VALID_LAYOUT
        )

    async def test_creator_lists_a_published_template_in_the_library(
        self, client, template, creator, create, auth_as
    ):
        viewer = await create(ActivatedUserFactory)
        auth_as(creator)
        await client.post(f"/sheet_templates/{template.id}/publish")

        response = await client.patch(
            f"/sheet_templates/{template.id}/status", json={"status": "public"}
        )

        assert response.status_code == 200
        assert response.json()["status"] == "public"
        auth_as(viewer)
        library = await client.get("/sheet_templates/library")
        assert [s["id"] for s in library.json()["sheet_templates"]] == [template.id]

    async def test_going_back_to_private_leaves_the_library(
        self, client, template, creator, create, auth_as
    ):
        viewer = await create(ActivatedUserFactory)
        auth_as(creator)
        await client.post(f"/sheet_templates/{template.id}/publish")
        await client.patch(
            f"/sheet_templates/{template.id}/status", json={"status": "public"}
        )

        response = await client.patch(
            f"/sheet_templates/{template.id}/status", json={"status": "private"}
        )

        assert response.status_code == 200
        assert response.json()["status"] == "private"
        auth_as(viewer)
        library = await client.get("/sheet_templates/library")
        assert library.json()["sheet_templates"] == []

    async def test_conflicts_when_the_template_has_no_published_version(
        self, client, template, creator, auth_as
    ):
        auth_as(creator)

        response = await client.patch(
            f"/sheet_templates/{template.id}/status", json={"status": "public"}
        )

        assert response.status_code == 409

    async def test_forbids_non_creator(self, client, template, create, auth_as):
        auth_as(await create(ActivatedUserFactory))

        response = await client.patch(
            f"/sheet_templates/{template.id}/status", json={"status": "public"}
        )

        assert response.status_code == 403
        assert "visibility" in response.json()["errors"][0]["detail"]

    async def test_returns_the_creators_open_draft(
        self, client, template, creator, auth_as
    ):
        auth_as(creator)
        await client.post(f"/sheet_templates/{template.id}/publish")
        await client.patch(
            f"/sheet_templates/{template.id}",
            json={"name": "Fighter", "layout": _add_input_field(VALID_LAYOUT)},
        )

        response = await client.patch(
            f"/sheet_templates/{template.id}/status", json={"status": "public"}
        )

        assert response.status_code == 200
        assert response.json()["is_draft"] is True
        assert response.json()["latest_version_number"] == 1

    @pytest.mark.parametrize(
        "current", [SheetTemplate.Status.OFFICIAL, SheetTemplate.Status.RETIRED]
    )
    async def test_forbids_changing_an_admin_managed_status(
        self, client, template, creator, db_session, auth_as, current
    ):
        auth_as(creator)
        await client.post(f"/sheet_templates/{template.id}/publish")
        template.status = current
        await db_session.flush()

        response = await client.patch(
            f"/sheet_templates/{template.id}/status", json={"status": "private"}
        )

        assert response.status_code == 403
        await db_session.refresh(template)
        assert template.status == current

    async def test_rejects_statuses_users_cannot_set(
        self, client, template, creator, auth_as
    ):
        auth_as(creator)

        response = await client.patch(
            f"/sheet_templates/{template.id}/status", json={"status": "official"}
        )

        assert response.status_code == 422


class TestDiscardSheetTemplateDraft:
    @pytest.fixture
    async def creator(self, create):
        return await create(ActivatedUserFactory)

    @pytest.fixture
    async def template(self, creator, create, db_session, wrap_in_savepoint):
        """A template published as v1, with a draft of further edits open."""
        system = await create(SystemFactory, id="dnd5e")
        repository = SheetTemplateRepository(db_session, principal=creator)
        template = await repository.create(
            name="Fighter", system_id=system.id, layout=VALID_LAYOUT
        )
        published = await repository.publish(await repository.get_draft(template.id))
        await repository.save_draft(
            template,
            layout=_add_input_field(published.layout),
            changelog=prose_doc("Added a field"),
        )
        return template

    async def test_deletes_the_draft_and_returns_the_published_version(
        self, client, template, creator, db_session, auth_as
    ):
        auth_as(creator)
        repository = SheetTemplateRepository(db_session, principal=creator)
        published = await repository.get_latest_published(template.id)

        response = await client.delete(f"/sheet_templates/{template.id}/draft")

        assert response.status_code == 200
        assert response.json()["version_id"] == published.id
        assert response.json()["version_number"] == 1
        assert response.json()["latest_version_number"] == 1
        assert response.json()["is_draft"] is False
        assert response.json()["layout"] == published.layout
        assert await repository.get_draft(template.id) is None

    async def test_returns_404_when_there_is_no_draft(
        self, client, template, creator, auth_as
    ):
        auth_as(creator)
        await client.delete(f"/sheet_templates/{template.id}/draft")

        response = await client.delete(f"/sheet_templates/{template.id}/draft")

        assert response.status_code == 404
        assert response.json()["errors"][0]["detail"] == "Template has no draft"

    async def test_conflicts_when_the_template_was_never_published(
        self, client, creator, create, db_session, auth_as
    ):
        system = await create(SystemFactory, id="pf2e")
        repository = SheetTemplateRepository(db_session, principal=creator)
        unpublished = await repository.create(name="Wizard", system_id=system.id)
        auth_as(creator)

        response = await client.delete(f"/sheet_templates/{unpublished.id}/draft")

        assert response.status_code == 409
        assert await repository.get_draft(unpublished.id) is not None


class TestGetSheetTemplateVersions:
    @pytest.fixture
    async def creator(self, create):
        return await create(ActivatedUserFactory)

    @pytest.fixture
    async def template(self, creator, create, db_session, wrap_in_savepoint):
        """A template published as v1 and v2, with a draft of further edits open."""
        system = await create(SystemFactory, id="dnd5e")
        repository = SheetTemplateRepository(db_session, principal=creator)
        template = await repository.create(
            name="Fighter", system_id=system.id, layout=VALID_LAYOUT
        )
        v1 = await repository.publish(await repository.get_draft(template.id))
        v2_draft = await repository.save_draft(
            template,
            layout=_add_input_field(v1.layout),
            changelog=prose_doc("Added a field"),
        )
        v2 = await repository.publish(v2_draft)
        await repository.save_draft(
            template,
            layout=_add_input_field(v2.layout),
            changelog=prose_doc("Unreleased"),
        )
        return template

    async def test_lists_published_versions_newest_first_without_the_draft(
        self, client, template, creator, create, db_session, auth_as
    ):
        template.status = SheetTemplate.Status.PUBLIC
        await db_session.flush()
        auth_as(await create(ActivatedUserFactory))
        repository = SheetTemplateRepository(db_session, principal=creator)
        v1 = await repository.get_published(template.id, 1)
        v2 = await repository.get_published(template.id, 2)

        response = await client.get(f"/sheet_templates/{template.id}/versions")

        assert response.status_code == 200
        versions = response.json()["versions"]
        assert [v["number"] for v in versions] == [2, 1]
        assert versions[0]["changelog"] == prose_doc("Added a field")
        assert versions[1]["changelog"] is None
        assert [datetime.fromisoformat(v["published_at"]) for v in versions] == [
            v2.published_at,
            v1.published_at,
        ]


class TestCopySheetTemplate:
    @pytest.fixture
    async def creator(self, create):
        return await create(ActivatedUserFactory)

    @pytest.fixture
    async def copier(self, create):
        return await create(ActivatedUserFactory)

    @pytest.fixture
    async def template(self, creator, create, db_session, wrap_in_savepoint):
        """A private template published as v1 and v2, with a draft of further
        edits open."""
        system = await create(SystemFactory, id="dnd5e")
        repository = SheetTemplateRepository(db_session, principal=creator)
        template = await repository.create(
            name="Fighter", system_id=system.id, layout=VALID_LAYOUT
        )
        template.description = prose_doc("A sturdy fighter")
        v1 = await repository.publish(await repository.get_draft(template.id))
        v2 = await repository.publish(
            await repository.save_draft(
                template,
                layout=_add_input_field(v1.layout),
                changelog=prose_doc("Added a field"),
            )
        )
        await repository.save_draft(
            template,
            layout=_add_input_field(v2.layout),
            changelog=prose_doc("Unreleased"),
        )
        return template

    async def _give_character(
        self, db_session, user, template, label="Brienne", version_number=1
    ):
        version = await SheetTemplateRepository(
            db_session, principal=user
        ).get_published(template.id, version_number)
        await CharacterRepository(db_session, principal=user).create(
            sheet_template_id=template.id,
            sheet_template_version_id=version.id,
            label=label,
        )

    async def test_returns_404_when_template_missing(self, authed_client):
        client, _user = authed_client

        response = await client.post("/sheet_templates/999999/copy")

        assert response.status_code == 404

    async def test_copies_the_latest_published_version_into_a_new_draft(
        self, client, template, creator, copier, db_session, auth_as
    ):
        template.status = SheetTemplate.Status.PUBLIC
        await db_session.flush()
        v2 = await SheetTemplateRepository(db_session, principal=creator).get_published(
            template.id, 2
        )
        auth_as(copier)

        response = await client.post(f"/sheet_templates/{template.id}/copy")

        assert response.status_code == 200
        repository = SheetTemplateRepository(db_session, principal=copier)
        copied = await repository.get(response.json()["id"])
        assert copied.creator_id == copier.id
        assert copied.name == "Fighter (Copy)"
        assert copied.system_id == template.system_id
        assert copied.description == prose_doc("A sturdy fighter")
        assert copied.forked_from_id == template.id
        assert copied.status == SheetTemplate.Status.PRIVATE
        draft = await repository.get_draft(copied.id)
        # Ids included: they're kept so characters can move to the copy.
        assert draft.layout == v2.layout
        assert draft.changelog is None
        assert await repository.get_latest_published(copied.id) is None
        assert response.json()["characters"] == []

    async def test_copies_the_requested_version(
        self, client, template, creator, db_session, auth_as
    ):
        v1 = await SheetTemplateRepository(db_session, principal=creator).get_published(
            template.id, 1
        )
        auth_as(creator)

        response = await client.post(
            f"/sheet_templates/{template.id}/copy", params={"version": 1}
        )

        assert response.status_code == 200
        draft = await SheetTemplateRepository(db_session, principal=creator).get_draft(
            response.json()["id"]
        )
        assert draft.layout == v1.layout

    async def test_returns_404_for_an_unknown_version(
        self, client, template, creator, auth_as
    ):
        auth_as(creator)

        response = await client.post(
            f"/sheet_templates/{template.id}/copy", params={"version": 3}
        )

        assert response.status_code == 404

    async def test_returns_404_for_a_never_published_template(
        self, client, creator, create, db_session, auth_as
    ):
        system = await create(SystemFactory, id="pf2e")
        repository = SheetTemplateRepository(db_session, principal=creator)
        unpublished = await repository.create(name="Wizard", system_id=system.id)
        auth_as(creator)

        response = await client.post(f"/sheet_templates/{unpublished.id}/copy")

        assert response.status_code == 404

    async def test_a_character_on_a_private_template_allows_copying_it(
        self, client, template, copier, db_session, auth_as
    ):
        await self._give_character(db_session, copier, template)
        auth_as(copier)

        response = await client.post(f"/sheet_templates/{template.id}/copy")

        assert response.status_code == 200

    async def test_another_users_character_does_not_allow_copying_a_private_template(
        self, client, template, copier, create, db_session, auth_as
    ):
        await self._give_character(
            db_session, await create(ActivatedUserFactory), template
        )
        auth_as(copier)

        response = await client.post(f"/sheet_templates/{template.id}/copy")

        assert response.status_code == 403
        copies = await db_session.scalars(
            select(SheetTemplate).where(SheetTemplate.forked_from_id == template.id)
        )
        assert copies.all() == []

    async def test_a_deleted_templates_copy_is_published_and_lists_movable_characters(
        self, client, template, creator, copier, create, db_session, auth_as
    ):
        await self._give_character(db_session, copier, template)
        await self._give_character(
            db_session, copier, template, label="Podrick", version_number=2
        )
        await self._give_character(
            db_session, await create(ActivatedUserFactory), template, label="Stranger"
        )
        await SheetTemplateRepository(db_session, principal=creator).delete(template)
        auth_as(copier)

        response = await client.post(
            f"/sheet_templates/{template.id}/copy", params={"version": 1}
        )

        assert response.status_code == 200
        repository = SheetTemplateRepository(db_session, principal=copier)
        copied = await repository.get(response.json()["id"])
        assert copied.forked_from_id == template.id
        published = await repository.get_latest_published(copied.id)
        assert published.number == 1
        assert await repository.get_draft(copied.id) is None
        # Only the caller's own characters on the copied version are offered the
        # move.
        assert [c["label"] for c in response.json()["characters"]] == ["Brienne"]

    async def test_returns_404_for_a_deleted_template_without_a_character_on_it(
        self, client, template, creator, db_session, auth_as
    ):
        await SheetTemplateRepository(db_session, principal=creator).delete(template)
        auth_as(creator)

        response = await client.post(f"/sheet_templates/{template.id}/copy")

        assert response.status_code == 404


def _layout_with(*elements):
    return {
        "schema_version": 1,
        "elements": [_REQUIRED_NAME, _REQUIRED_NOTES, *elements],
    }


def _layout_with_only(*elements):
    return {"schema_version": 1, "elements": list(elements)}


_REQUIRED_NAME = {"type": "input", "name": "name"}
_REQUIRED_NOTES = {"type": "textarea", "name": "notes"}


class TestPublishSheetTemplateFieldIds:
    @pytest.fixture
    async def creator(self, create):
        return await create(ActivatedUserFactory)

    @pytest.fixture
    async def template(self, creator, create, db_session, wrap_in_savepoint):
        system = await create(SystemFactory, id="dnd5e")
        repository = SheetTemplateRepository(db_session, principal=creator)
        return await repository.create(name="Fighter", system_id=system.id)

    async def _save_and_publish(self, client, template_id, layout):
        await client.patch(
            f"/sheet_templates/{template_id}",
            json={"name": "Fighter", "layout": layout},
        )
        return await client.post(f"/sheet_templates/{template_id}/publish")

    async def test_removing_a_field_reports_its_id_as_removed(
        self, client, template, creator, auth_as
    ):
        auth_as(creator)
        first = await self._save_and_publish(
            client, template.id, _layout_with({"type": "input", "name": "hp"})
        )
        name_el, notes_el, hp_el = first.json()["layout"]["elements"]

        second = await self._save_and_publish(
            client,
            template.id,
            {"schema_version": 1, "elements": [name_el, notes_el]},
        )

        assert second.status_code == 200
        assert second.json()["removed_field_ids"] == [hp_el["id"]]
        assert second.json()["added_field_ids"] == []


class TestDraftRemovedFields:
    @pytest.fixture
    async def creator(self, create):
        return await create(ActivatedUserFactory)

    @pytest.fixture
    async def template(self, creator, create, db_session, wrap_in_savepoint):
        """A template published as v1 with an `hp` field."""
        system = await create(SystemFactory, id="dnd5e")
        repository = SheetTemplateRepository(db_session, principal=creator)
        template = await repository.create(
            name="Fighter",
            system_id=system.id,
            layout=_layout_with({"type": "input", "name": "hp"}),
        )
        await repository.publish(await repository.get_draft(template.id))
        return template

    async def _published_elements(self, db_session, creator, template):
        repository = SheetTemplateRepository(db_session, principal=creator)
        return (await repository.get_latest_published(template.id)).layout["elements"]

    async def test_saving_a_draft_reports_the_dropped_fields(
        self, client, template, creator, db_session, auth_as
    ):
        name_el, notes_el, hp_el = await self._published_elements(
            db_session, creator, template
        )
        auth_as(creator)

        response = await client.patch(
            f"/sheet_templates/{template.id}",
            json={
                "name": "Fighter",
                "layout": {"schema_version": 1, "elements": [name_el, notes_el]},
            },
        )

        assert response.status_code == 200
        assert response.json()["removed_fields"] == [
            {"id": hp_el["id"], "label": "hp", "moved": False}
        ]

    async def test_fetching_the_draft_reports_the_dropped_fields(
        self, client, template, creator, db_session, auth_as
    ):
        name_el, notes_el, hp_el = await self._published_elements(
            db_session, creator, template
        )
        repository = SheetTemplateRepository(db_session, principal=creator)
        await repository.save_draft(
            template,
            layout={"schema_version": 1, "elements": [name_el, notes_el]},
            changelog=None,
        )
        auth_as(creator)

        response = await client.get(f"/sheet_templates/{template.id}")

        assert response.json()["is_draft"] is True
        assert response.json()["removed_fields"] == [
            {"id": hp_el["id"], "label": "hp", "moved": False}
        ]

    async def test_reports_a_field_moved_into_a_repeater(
        self, client, template, creator, db_session, auth_as
    ):
        name_el, notes_el, hp_el = await self._published_elements(
            db_session, creator, template
        )
        auth_as(creator)
        repeater = {"type": "repeater", "name": "rows", "content": [hp_el]}

        response = await client.patch(
            f"/sheet_templates/{template.id}",
            json={
                "name": "Fighter",
                "layout": _layout_with_only(name_el, notes_el, repeater),
            },
        )

        assert response.json()["removed_fields"] == [
            {"id": hp_el["id"], "label": "hp", "moved": True}
        ]

    async def test_a_published_version_reports_nothing(
        self, client, template, creator, db_session, auth_as
    ):
        name_el, notes_el, _hp_el = await self._published_elements(
            db_session, creator, template
        )
        repository = SheetTemplateRepository(db_session, principal=creator)
        await repository.save_draft(
            template,
            layout={"schema_version": 1, "elements": [name_el, notes_el]},
            changelog=None,
        )
        auth_as(creator)

        response = await client.get(f"/sheet_templates/{template.id}?version=1")

        assert response.json()["is_draft"] is False
        assert response.json()["removed_fields"] == []
