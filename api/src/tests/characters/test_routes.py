import io

import pytest
from PIL import Image
from sqlalchemy import select, text

from app.characters.schemas import MAX_VALUES_SIZE
from app.configs import configs
from app.models import (
    Character,
    CharacterFavorite,
    Player,
    SheetTemplate,
    UserMeta,
)
from app.repositories import (
    CharacterRepository,
    GameRepository,
    PlayerRepository,
    SheetTemplateRepository,
)
from tests.factories import ActivatedUserFactory, ForumFactory, SystemFactory

TEMPLATE_LAYOUT = {
    "schema_version": 1,
    "elements": [
        {"type": "header", "text": "Combat"},
        {"type": "input", "name": "str", "id": "str1"},
        {
            "type": "template_grid",
            "name": "skills",
            "id": "skl1",
            "items": [{"key": "stealth", "label": "Stealth", "id": "stl1"}],
            "template": [{"type": "input", "name": "rank", "id": "rnk1"}],
        },
    ],
}

# A template with the required `name` field, which is copied onto the character.
NAMED_TEMPLATE_LAYOUT = {
    "schema_version": 1,
    "elements": [{"type": "input", "name": "name", "id": "nm1"}],
}


def _make_png_bytes(size=(10, 10)):
    buffer = io.BytesIO()
    Image.new("RGB", size, color="red").save(buffer, format="PNG")
    return buffer.getvalue()


async def _make_template(db_session, creator, system, *, status):
    repository = SheetTemplateRepository(db_session, principal=creator)
    template = await repository.create(
        name="Fighter", system_id=system.id, layout=TEMPLATE_LAYOUT
    )
    await repository.publish(await repository.get_draft(template.id))
    template.status = status
    await db_session.flush()
    return template


# Live fields at the root, in a grid row and in a repeater row, next to a field
# that isn't live. The root `name` field is live so it can be checked against
# `Character.name`.
LIVE_TEMPLATE_LAYOUT = {
    "schema_version": 1,
    "elements": [
        {"type": "input", "name": "name", "id": "nm1", "live": True},
        {"type": "input", "name": "hp", "id": "hp1", "live": True},
        {"type": "input", "name": "ac", "id": "ac1"},
        {"type": "checkbox", "name": "inspired", "id": "ins1", "live": True},
        {
            "type": "template_grid",
            "name": "skills",
            "id": "skl1",
            "items": [{"key": "stealth", "label": "Stealth", "id": "stl1"}],
            "template": [{"type": "input", "name": "rank", "id": "rnk1", "live": True}],
        },
        {
            "type": "repeater",
            "name": "items",
            "id": "itm1",
            "content": [{"type": "input", "name": "qty", "id": "qty1", "live": True}],
        },
    ],
}


async def _live_character(db_session, owner, system, template_creator):
    repository = SheetTemplateRepository(db_session, principal=template_creator)
    template = await repository.create(
        name="Live", system_id=system.id, layout=LIVE_TEMPLATE_LAYOUT
    )
    await repository.publish(await repository.get_draft(template.id))
    template.status = SheetTemplate.Status.PUBLIC
    await db_session.flush()
    return await _create_character(db_session, owner, template, "Aria")


async def _game_with_gm(create, db_session, system, gm):
    await create(ForumFactory, id=2, heritage=[])
    # Forcing an explicit id bypasses the "forums_id_seq" sequence, so any
    # later auto-generated forum id in the test could collide with it.
    await db_session.execute(
        text(
            "SELECT setval(pg_get_serial_sequence('forums', 'id'), "
            "(SELECT MAX(id) FROM forums))"
        )
    )
    game = await GameRepository(db_session, principal=gm).create(
        "My Campaign",
        system.id,
        [system.id],
        gm.id,
        "1/d",
        4,
        1,
        None,
        None,
        True,
        None,
        None,
    )
    return game


async def _create_character(db_session, owner, template, label, **kwargs):
    """Create a character pinned to the template's latest published version."""
    version = await SheetTemplateRepository(
        db_session, principal=owner
    ).get_latest_published(template.id)
    return await CharacterRepository(db_session, principal=owner).create(
        sheet_template_id=template.id,
        sheet_template_version_id=version.id,
        label=label,
        **kwargs,
    )


@pytest.fixture
async def system(create):
    return await create(SystemFactory, id="dnd5e", name="D&D 5e")


@pytest.fixture
async def template_creator(create):
    return await create(ActivatedUserFactory)


@pytest.fixture
async def public_template(db_session, template_creator, system, wrap_in_savepoint):
    return await _make_template(
        db_session, template_creator, system, status=SheetTemplate.Status.PUBLIC
    )


@pytest.fixture
async def private_template(db_session, template_creator, system, wrap_in_savepoint):
    return await _make_template(
        db_session, template_creator, system, status=SheetTemplate.Status.PRIVATE
    )


class TestCreateCharacter:
    async def test_returns_404_when_template_missing(self, authed_client):
        client, _user = authed_client

        response = await client.post(
            "/characters/",
            json={"label": "Aragorn", "sheet_template_id": 999999},
        )

        assert response.status_code == 404
        assert response.json()["errors"][0]["code"] == "not_found"

    async def test_reports_a_missing_field_in_the_errors_shape(self, authed_client):
        client, _user = authed_client

        response = await client.post("/characters/", json={"label": "Aragorn"})

        assert response.status_code == 422
        assert response.json()["errors"] == [
            {
                "field": "sheet_template_id",
                "code": "validation_error",
                "detail": "Field required",
            }
        ]

    @pytest.mark.parametrize(
        "body", [{}, {"label": None}, {"label": "  "}], ids=["missing", "null", "blank"]
    )
    async def test_requires_a_label(self, authed_client, body):
        client, _user = authed_client

        response = await client.post(
            "/characters/", json={**body, "sheet_template_id": 1}
        )

        assert response.status_code == 422
        assert response.json()["errors"] == [
            {
                "field": "label",
                "code": "validation_error",
                "detail": "Label is required.",
            }
        ]

    async def test_forbids_a_private_template_owned_by_someone_else(
        self, client, private_template, create, auth_as
    ):
        stranger = await create(ActivatedUserFactory)
        auth_as(stranger)

        response = await client.post(
            "/characters/",
            json={"label": "Aragorn", "sheet_template_id": private_template.id},
        )

        assert response.status_code == 403
        assert response.json()["errors"][0]["code"] == "forbidden"

    async def test_creates_a_character_from_a_public_template(
        self, client, public_template, create, auth_as, db_session
    ):
        user = await create(ActivatedUserFactory)
        auth_as(user)

        response = await client.post(
            "/characters/",
            # Padded label also asserts `label` runs through filtered_str().
            json={"label": "  Aragorn  ", "sheet_template_id": public_template.id},
        )

        assert response.status_code == 200
        character = await db_session.get(Character, response.json()["id"])
        assert character is not None
        assert character.user_id == user.id
        assert character.sheet_template_id == public_template.id
        assert character.label == "Aragorn"
        assert character.type == Character.Type.PC

    async def test_pins_the_latest_published_version(
        self, client, public_template, template_creator, create, auth_as, db_session
    ):
        repository = SheetTemplateRepository(db_session, principal=template_creator)
        draft = await repository.save_draft(
            public_template, layout={"schema_version": 1, "elements": []}
        )
        newer = await repository.publish(draft)
        user = await create(ActivatedUserFactory)
        auth_as(user)

        response = await client.post(
            "/characters/",
            json={"label": "Aragorn", "sheet_template_id": public_template.id},
        )

        assert response.status_code == 200
        character = await db_session.get(Character, response.json()["id"])
        assert newer.number == 2
        assert character.sheet_template_version_id == newer.id

    async def test_returns_404_for_a_deleted_template(
        self, client, public_template, template_creator, create, auth_as, db_session
    ):
        await SheetTemplateRepository(db_session, principal=template_creator).delete(
            public_template
        )
        auth_as(await create(ActivatedUserFactory))

        response = await client.post(
            "/characters/",
            json={"label": "Aragorn", "sheet_template_id": public_template.id},
        )

        assert response.status_code == 404

    async def test_rejects_a_template_with_no_published_version(
        self, client, template_creator, system, auth_as, db_session
    ):
        repository = SheetTemplateRepository(db_session, principal=template_creator)
        template = await repository.create(name="Wip", system_id=system.id)
        auth_as(template_creator)

        response = await client.post(
            "/characters/", json={"label": "Aragorn", "sheet_template_id": template.id}
        )

        assert response.status_code == 409

    async def test_creator_can_use_their_own_private_template(
        self, client, private_template, template_creator, auth_as
    ):
        auth_as(template_creator)

        response = await client.post(
            "/characters/",
            json={"label": "Aragorn", "sheet_template_id": private_template.id},
        )

        assert response.status_code == 200

    async def test_stores_the_requested_type(
        self, client, public_template, create, auth_as, db_session
    ):
        user = await create(ActivatedUserFactory)
        auth_as(user)

        response = await client.post(
            "/characters/",
            json={
                "label": "The Innkeeper",
                "sheet_template_id": public_template.id,
                "type": "npc",
            },
        )

        assert response.status_code == 200
        character = await db_session.get(Character, response.json()["id"])
        assert character.type == Character.Type.NPC


class TestGetCharacter:
    @pytest.fixture
    async def owner(self, create):
        return await create(ActivatedUserFactory)

    @pytest.fixture
    async def character(self, db_session, owner, public_template, wrap_in_savepoint):
        return await _create_character(db_session, owner, public_template, "Aragorn")

    async def test_returns_404_when_missing(self, authed_client):
        client, _user = authed_client

        response = await client.get("/characters/999999")

        assert response.status_code == 404
        assert response.json()["errors"][0]["code"] == "not_found"

    async def test_returns_the_serialized_character(
        self, client, character, owner, template_creator, public_template, auth_as
    ):
        auth_as(owner)

        response = await client.get(f"/characters/{character.id}")

        assert response.status_code == 200
        assert response.json() == {
            "id": character.id,
            "user_id": owner.id,
            "label": "Aragorn",
            "name": None,
            "type": "pc",
            "values": None,
            "in_library": False,
            "game_id": None,
            "sheet_template_id": public_template.id,
            "sheet_template": {
                "id": public_template.id,
                "name": "Fighter",
                "creator": {
                    "id": template_creator.id,
                    "username": template_creator.username,
                    "avatar": template_creator.avatar,
                },
                "system": {"id": "dnd5e", "name": "D&D 5e", "has_logo": False},
            },
            "template_deleted": False,
            "version_id": character.sheet_template_version_id,
            "version_number": 1,
            "layout": TEMPLATE_LAYOUT,
            "avatars": [],
            "can_edit_live": True,
        }

    async def test_loads_the_template_creators_avatar_when_they_arent_the_viewer(
        self, client, character, owner, template_creator, db_session, auth_as
    ):
        # A real request starts with only the viewer loaded; here the creator
        # would otherwise sit in the session with `meta` already filled.
        # A set avatar, so the response can't match by falling back to the default.
        template_creator.meta.append(
            UserMeta(key=UserMeta.MetaKeys.AVATAR_EXT.value, value="jpg")
        )
        await db_session.flush()
        # Read everything needed before expiring: an expired attribute can't
        # lazy-load outside the async session.
        character_id = character.id
        template_creator_id = template_creator.id
        auth_as(owner)
        db_session.expire_all()

        response = await client.get(f"/characters/{character_id}")

        assert response.status_code == 200
        assert (
            response.json()["sheet_template"]["creator"]["avatar"]
            == f"{template_creator_id}.jpg"
        )

    async def test_serves_the_pinned_layout_after_the_template_changes(
        self,
        client,
        character,
        owner,
        template_creator,
        public_template,
        db_session,
        auth_as,
    ):
        repository = SheetTemplateRepository(db_session, principal=template_creator)
        draft = await repository.save_draft(
            public_template, layout={"schema_version": 1, "elements": []}
        )
        await repository.publish(draft)
        auth_as(owner)

        response = await client.get(f"/characters/{character.id}")

        assert response.json()["layout"] == TEMPLATE_LAYOUT

    async def test_a_deleted_template_leaves_the_character_readable(
        self,
        client,
        character,
        owner,
        template_creator,
        public_template,
        db_session,
        auth_as,
    ):
        await SheetTemplateRepository(db_session, principal=template_creator).delete(
            public_template
        )
        auth_as(owner)

        response = await client.get(f"/characters/{character.id}")

        assert response.status_code == 200
        body = response.json()
        assert body["template_deleted"] is True
        # The template's details stay, so the character keeps its system.
        assert body["sheet_template"]["id"] == public_template.id
        assert body["sheet_template"]["system"] == {
            "id": "dnd5e",
            "name": "D&D 5e",
            "has_logo": False,
        }
        assert body["layout"] == TEMPLATE_LAYOUT

    async def test_forbids_a_non_owner_when_not_in_library(
        self, client, character, create, auth_as
    ):
        stranger = await create(ActivatedUserFactory)
        auth_as(stranger)

        response = await client.get(f"/characters/{character.id}")

        assert response.status_code == 403
        assert response.json()["errors"][0]["code"] == "forbidden"

    async def test_non_owner_can_read_a_library_character(
        self, client, character, create, auth_as, db_session
    ):
        character.in_library = True
        await db_session.flush()
        stranger = await create(ActivatedUserFactory)
        auth_as(stranger)

        response = await client.get(f"/characters/{character.id}")

        assert response.status_code == 200
        assert response.json()["id"] == character.id

    @pytest.mark.parametrize("is_gm", [True, False])
    async def test_only_gms_of_its_game_can_read_a_submitted_character(
        self, client, character, create, auth_as, db_session, system, is_gm
    ):
        await create(ForumFactory, id=2, heritage=[])
        # Forcing an explicit id bypasses the "forums_id_seq" sequence, so any
        # later auto-generated forum id in this test could collide with it.
        await db_session.execute(
            text(
                "SELECT setval(pg_get_serial_sequence('forums', 'id'), "
                "(SELECT MAX(id) FROM forums))"
            )
        )
        gm = await create(ActivatedUserFactory)
        game = await GameRepository(db_session, principal=gm).create(
            "My Campaign",
            system.id,
            [system.id],
            gm.id,
            "1/d",
            4,
            1,
            None,
            None,
            True,
            None,
            None,
        )
        if is_gm:
            viewer = gm
        else:
            viewer = await create(ActivatedUserFactory)
            await PlayerRepository(db_session, principal=gm).attach_player_to_game(
                game.id, viewer.id, state=Player.States.ACCEPTED
            )
        character.game_id = game.id
        await db_session.flush()
        auth_as(viewer)

        response = await client.get(f"/characters/{character.id}")

        assert response.status_code == (200 if is_gm else 403)
        if is_gm:
            assert response.json()["game_id"] == game.id

    @pytest.mark.parametrize(
        ("who", "approved", "expected"),
        [
            ("gm", True, True),
            ("gm", False, False),
            ("library_viewer", False, False),
        ],
    )
    async def test_reports_whether_the_viewer_can_edit_live_fields(
        self,
        client,
        character,
        create,
        auth_as,
        db_session,
        system,
        who,
        approved,
        expected,
    ):
        viewer = await create(ActivatedUserFactory)
        if who == "gm":
            game = await _game_with_gm(create, db_session, system, viewer)
            character.game_id = game.id
            character.approved = approved
        if who == "library_viewer":
            character.in_library = True
        await db_session.flush()
        auth_as(viewer)

        response = await client.get(f"/characters/{character.id}")

        assert response.status_code == 200
        assert response.json()["can_edit_live"] is expected


class TestGetCharacters:
    @pytest.fixture
    async def owner(self, create):
        return await create(ActivatedUserFactory)

    @pytest.fixture
    async def game(self, create, db_session, system, wrap_in_savepoint):
        await create(ForumFactory, id=2, heritage=[])
        # Forcing an explicit id bypasses the "forums_id_seq" sequence, so any
        # later auto-generated forum id in this test could collide with it.
        await db_session.execute(
            text(
                "SELECT setval(pg_get_serial_sequence('forums', 'id'), "
                "(SELECT MAX(id) FROM forums))"
            )
        )
        gm = await create(ActivatedUserFactory)
        return await GameRepository(db_session, principal=gm).create(
            "My Campaign",
            system.id,
            [],
            gm.id,
            "1/d",
            4,
            1,
            None,
            None,
            True,
            None,
            None,
        )

    async def _make_character(
        self, db_session, owner, template, label, type=Character.Type.PC
    ):
        return await _create_character(db_session, owner, template, label, type=type)

    async def test_only_returns_the_principals_characters(
        self,
        client,
        public_template,
        owner,
        create,
        auth_as,
        db_session,
        wrap_in_savepoint,
    ):
        stranger = await create(ActivatedUserFactory)
        await self._make_character(db_session, stranger, public_template, "Legolas")
        character = await self._make_character(
            db_session, owner, public_template, "Aragorn"
        )
        character.values = {"str": 18}
        await db_session.flush()
        auth_as(owner)

        response = await client.get("/characters")

        assert response.status_code == 200
        assert response.json()["total"] == 1
        assert response.json()["characters"] == [
            {
                "id": character.id,
                "label": "Aragorn",
                "name": None,
                "type": "pc",
                "in_library": False,
                "user": {"id": owner.id, "username": owner.username},
                "sheet_template_id": public_template.id,
                "sheet_template": {
                    "id": public_template.id,
                    "name": "Fighter",
                    "system": {"id": "dnd5e", "name": "D&D 5e", "has_logo": False},
                },
                "template_deleted": False,
                "favorited": False,
            }
        ]

    async def test_a_deleted_template_keeps_its_characters_system(
        self,
        client,
        public_template,
        template_creator,
        owner,
        system,
        create,
        auth_as,
        db_session,
        wrap_in_savepoint,
    ):
        other_system = await create(SystemFactory, id="pf2e", sort_name="ZZZ System")
        gone = await _make_template(
            db_session,
            template_creator,
            system,
            status=SheetTemplate.Status.PUBLIC,
        )
        other_template = await _make_template(
            db_session,
            template_creator,
            other_system,
            status=SheetTemplate.Status.PUBLIC,
        )
        await self._make_character(db_session, owner, gone, "Zed")
        await self._make_character(db_session, owner, public_template, "Aaron")
        await self._make_character(db_session, owner, other_template, "Bob")
        await SheetTemplateRepository(db_session, principal=template_creator).delete(
            gone
        )
        auth_as(owner)

        response = await client.get("/characters")

        body = response.json()
        # Sorted by its system like any other character, not pushed to the end.
        assert [c["label"] for c in body["characters"]] == ["Aaron", "Zed", "Bob"]
        assert body["characters"][1]["template_deleted"] is True
        assert body["characters"][1]["sheet_template"]["system"]["id"] == "dnd5e"

        filtered = await client.get("/characters", params={"systems": "dnd5e"})

        assert filtered.json()["total"] == 2
        assert [c["label"] for c in filtered.json()["characters"]] == ["Aaron", "Zed"]

    async def test_leaves_out_deleted_characters(
        self, client, public_template, owner, auth_as, db_session, wrap_in_savepoint
    ):
        gone = await self._make_character(db_session, owner, public_template, "Boromir")
        await self._make_character(db_session, owner, public_template, "Aragorn")
        await CharacterRepository(db_session, principal=owner).delete(gone)
        auth_as(owner)

        response = await client.get("/characters")

        body = response.json()
        assert body["total"] == 1
        assert [c["label"] for c in body["characters"]] == ["Aragorn"]

    async def test_orders_favorited_first_then_system_then_label(
        self,
        client,
        owner,
        template_creator,
        create,
        auth_as,
        db_session,
        wrap_in_savepoint,
    ):
        # ids are deliberately the reverse of sort_name, so the assertion
        # below only passes if ordering actually uses System.sort_name.
        system_a = await create(SystemFactory, id="zzz", sort_name="AAA System")
        system_z = await create(SystemFactory, id="aaa", sort_name="ZZZ System")
        template_a = await _make_template(
            db_session, template_creator, system_a, status=SheetTemplate.Status.PUBLIC
        )
        template_z = await _make_template(
            db_session, template_creator, system_z, status=SheetTemplate.Status.PUBLIC
        )
        await self._make_character(db_session, owner, template_a, "Alpha")
        await self._make_character(db_session, owner, template_z, "Aardvark")
        fav_z = await self._make_character(db_session, owner, template_z, "Yan")
        fav_a = await self._make_character(db_session, owner, template_a, "Zoe")
        fav_z2 = await self._make_character(db_session, owner, template_z, "Aaron")
        db_session.add_all(
            CharacterFavorite(user_id=owner.id, character_id=c.id)
            for c in (fav_z, fav_a, fav_z2)
        )
        await db_session.flush()
        auth_as(owner)

        response = await client.get("/characters")

        body = response.json()
        assert [(c["label"], c["favorited"]) for c in body["characters"]] == [
            ("Zoe", True),
            ("Aaron", True),
            ("Yan", True),
            ("Alpha", False),
            ("Aardvark", False),
        ]
        assert body["total"] == 5

    async def test_other_users_favorites_do_not_affect_the_order(
        self,
        client,
        public_template,
        owner,
        create,
        auth_as,
        db_session,
        wrap_in_savepoint,
    ):
        stranger = await create(ActivatedUserFactory)
        await self._make_character(db_session, owner, public_template, "Alpha")
        later = await self._make_character(db_session, owner, public_template, "Zed")
        db_session.add(CharacterFavorite(user_id=stranger.id, character_id=later.id))
        await db_session.flush()
        auth_as(owner)

        response = await client.get("/characters")

        assert [
            (c["label"], c["favorited"]) for c in response.json()["characters"]
        ] == [
            ("Alpha", False),
            ("Zed", False),
        ]

    async def test_filters_by_search(
        self, client, public_template, owner, auth_as, db_session, wrap_in_savepoint
    ):
        await self._make_character(db_session, owner, public_template, "Aragorn")
        await self._make_character(db_session, owner, public_template, "Legolas")
        auth_as(owner)

        response = await client.get("/characters", params={"search": "arag"})

        assert response.status_code == 200
        body = response.json()
        assert body["total"] == 1
        assert [c["label"] for c in body["characters"]] == ["Aragorn"]

    async def test_filters_by_type(
        self, client, public_template, owner, auth_as, db_session, wrap_in_savepoint
    ):
        await self._make_character(
            db_session, owner, public_template, "Aragorn", type=Character.Type.PC
        )
        await self._make_character(
            db_session, owner, public_template, "Orc Grunt", type=Character.Type.NPC
        )
        auth_as(owner)

        response = await client.get("/characters", params={"type": "npc"})

        assert response.status_code == 200
        body = response.json()
        assert body["total"] == 1
        assert [c["label"] for c in body["characters"]] == ["Orc Grunt"]

    async def test_filters_by_systems(
        self,
        client,
        owner,
        template_creator,
        create,
        auth_as,
        db_session,
        wrap_in_savepoint,
    ):
        for system_id, label in (
            ("coc", "Harvey"),
            ("dnd5e", "Aragorn"),
            ("pf2e", "Seelah"),
        ):
            system = await create(SystemFactory, id=system_id, sort_name=system_id)
            template = await _make_template(
                db_session, template_creator, system, status=SheetTemplate.Status.PUBLIC
            )
            await self._make_character(db_session, owner, template, label)
        auth_as(owner)

        response = await client.get(
            "/characters", params=[("systems", "dnd5e"), ("systems", "pf2e")]
        )

        assert response.status_code == 200
        body = response.json()
        assert body["total"] == 2
        assert [c["label"] for c in body["characters"]] == ["Aragorn", "Seelah"]

    async def test_filters_by_in_game(
        self,
        client,
        public_template,
        owner,
        game,
        auth_as,
        db_session,
        wrap_in_savepoint,
    ):
        await self._make_character(db_session, owner, public_template, "Aragorn")
        pending = await self._make_character(
            db_session, owner, public_template, "Boromir"
        )
        approved = await self._make_character(
            db_session, owner, public_template, "Gimli"
        )
        pending.game_id = game.id
        approved.game_id = game.id
        approved.approved = True
        await db_session.flush()
        auth_as(owner)

        free = await client.get("/characters", params={"in_game": "false"})
        in_game = await client.get("/characters", params={"in_game": "true"})

        assert free.json()["total"] == 1
        assert [c["label"] for c in free.json()["characters"]] == ["Aragorn"]
        # A submission awaiting approval already counts as in the game.
        assert in_game.json()["total"] == 2
        assert [c["label"] for c in in_game.json()["characters"]] == [
            "Boromir",
            "Gimli",
        ]

    async def test_paginates_results(
        self, client, public_template, owner, auth_as, db_session, wrap_in_savepoint
    ):
        per_page = configs.PAGINATE_PER_PAGE
        for i in range(per_page + 1):
            await self._make_character(
                db_session, owner, public_template, f"Char {i:03}"
            )
        auth_as(owner)

        first_page = await client.get("/characters")
        second_page = await client.get("/characters", params={"page": 2})

        assert first_page.status_code == 200
        assert second_page.status_code == 200
        first_body = first_page.json()
        second_body = second_page.json()
        assert first_body["total"] == per_page + 1
        assert first_body["page"] == 1
        assert len(first_body["characters"]) == per_page
        assert second_body["page"] == 2
        assert len(second_body["characters"]) == 1

    async def test_clamps_page_below_one(
        self, client, public_template, owner, auth_as, db_session, wrap_in_savepoint
    ):
        await self._make_character(db_session, owner, public_template, "Aragorn")
        auth_as(owner)

        response = await client.get("/characters", params={"page": 0})

        assert response.status_code == 200
        assert response.json()["page"] == 1
        assert [c["label"] for c in response.json()["characters"]] == ["Aragorn"]

    async def test_includes_favorited_library_characters_with_their_owner(
        self,
        client,
        public_template,
        owner,
        create,
        auth_as,
        db_session,
        wrap_in_savepoint,
    ):
        stranger = await create(ActivatedUserFactory)
        favorited = await self._make_character(
            db_session, stranger, public_template, "Legolas"
        )
        favorited.in_library = True
        await self._make_character(db_session, stranger, public_template, "Gimli")
        await self._make_character(db_session, owner, public_template, "Aragorn")
        db_session.add(CharacterFavorite(user_id=owner.id, character_id=favorited.id))
        await db_session.flush()
        auth_as(owner)

        response = await client.get("/characters")

        assert response.status_code == 200
        body = response.json()
        assert body["total"] == 2
        users = {c["label"]: c["user"] for c in body["characters"]}
        assert users == {
            "Aragorn": {"id": owner.id, "username": owner.username},
            "Legolas": {"id": stranger.id, "username": stranger.username},
        }

    async def test_excludes_favorites_no_longer_in_the_library(
        self,
        client,
        public_template,
        owner,
        create,
        auth_as,
        db_session,
        wrap_in_savepoint,
    ):
        stranger = await create(ActivatedUserFactory)
        delisted = await self._make_character(
            db_session, stranger, public_template, "Legolas"
        )
        db_session.add(CharacterFavorite(user_id=owner.id, character_id=delisted.id))
        await db_session.flush()
        auth_as(owner)

        response = await client.get("/characters")

        assert response.status_code == 200
        assert response.json()["total"] == 0


class TestGetLibrary:
    @pytest.fixture
    async def owner(self, create):
        return await create(ActivatedUserFactory)

    @pytest.fixture
    async def viewer(self, create):
        return await create(ActivatedUserFactory)

    async def _make_character(
        self,
        db_session,
        owner,
        template,
        label,
        type=Character.Type.PC,
        in_library=True,
    ):
        character = await _create_character(
            db_session, owner, template, label, type=type
        )
        character.in_library = in_library
        await db_session.flush()
        return character

    async def test_excludes_characters_whose_template_was_deleted(
        self,
        client,
        public_template,
        template_creator,
        owner,
        viewer,
        auth_as,
        db_session,
        wrap_in_savepoint,
    ):
        await self._make_character(db_session, owner, public_template, "Aragorn")
        await SheetTemplateRepository(db_session, principal=template_creator).delete(
            public_template
        )
        auth_as(viewer)

        response = await client.get("/characters/library")

        assert response.status_code == 200
        assert response.json()["total"] == 0
        assert response.json()["characters"] == []

    async def test_returns_only_id_label_system_user_and_favorited(
        self,
        client,
        public_template,
        owner,
        viewer,
        auth_as,
        db_session,
        wrap_in_savepoint,
    ):
        character = await self._make_character(
            db_session, owner, public_template, "Aragorn"
        )
        auth_as(viewer)

        response = await client.get("/characters/library")

        assert response.status_code == 200
        body = response.json()
        assert body["total"] == 1
        assert body["page"] == 1
        assert body["characters"] == [
            {
                "id": character.id,
                "label": "Aragorn",
                "system": {"id": "dnd5e", "name": "D&D 5e", "has_logo": False},
                "user": {"id": owner.id, "username": owner.username},
                "favorited": False,
            }
        ]

    async def test_returns_one_row_when_viewer_and_others_favorited(
        self,
        client,
        public_template,
        owner,
        viewer,
        create,
        auth_as,
        db_session,
        wrap_in_savepoint,
    ):
        other = await create(ActivatedUserFactory)
        only_others = await self._make_character(
            db_session, owner, public_template, "OnlyOthers"
        )
        both = await self._make_character(db_session, owner, public_template, "Both")
        db_session.add_all(
            [
                CharacterFavorite(user_id=other.id, character_id=only_others.id),
                CharacterFavorite(user_id=viewer.id, character_id=both.id),
                CharacterFavorite(user_id=other.id, character_id=both.id),
            ]
        )
        await db_session.flush()
        auth_as(viewer)

        response = await client.get("/characters/library")

        body = response.json()
        # A join on character_id alone would return one row per favoriting user,
        # and favorites from other users must not count as the viewer's.
        assert body["total"] == 2
        assert {c["label"]: c["favorited"] for c in body["characters"]} == {
            "OnlyOthers": False,
            "Both": True,
        }

    async def test_excludes_own_and_non_library_characters(
        self,
        client,
        public_template,
        owner,
        viewer,
        auth_as,
        db_session,
        wrap_in_savepoint,
    ):
        await self._make_character(db_session, owner, public_template, "Shared")
        await self._make_character(
            db_session, owner, public_template, "Hidden", in_library=False
        )
        await self._make_character(db_session, viewer, public_template, "Mine")
        auth_as(viewer)

        response = await client.get("/characters/library")

        body = response.json()
        assert body["total"] == 1
        assert [c["label"] for c in body["characters"]] == ["Shared"]

    async def test_orders_by_system_then_label(
        self,
        client,
        owner,
        viewer,
        template_creator,
        create,
        auth_as,
        db_session,
        wrap_in_savepoint,
    ):
        # ids are deliberately the reverse of sort_name.
        system_a = await create(SystemFactory, id="zzz", sort_name="AAA System")
        system_z = await create(SystemFactory, id="aaa", sort_name="ZZZ System")
        template_a = await _make_template(
            db_session, template_creator, system_a, status=SheetTemplate.Status.PUBLIC
        )
        template_z = await _make_template(
            db_session, template_creator, system_z, status=SheetTemplate.Status.PUBLIC
        )
        await self._make_character(db_session, owner, template_z, "Zed")
        await self._make_character(db_session, owner, template_a, "Beta")
        await self._make_character(db_session, owner, template_a, "Alpha")
        auth_as(viewer)

        response = await client.get("/characters/library")

        assert [c["label"] for c in response.json()["characters"]] == [
            "Alpha",
            "Beta",
            "Zed",
        ]

    async def test_filters_by_search(
        self,
        client,
        public_template,
        owner,
        viewer,
        auth_as,
        db_session,
        wrap_in_savepoint,
    ):
        await self._make_character(db_session, owner, public_template, "Aragorn")
        await self._make_character(db_session, owner, public_template, "Legolas")
        auth_as(viewer)

        response = await client.get("/characters/library", params={"search": "arag"})

        body = response.json()
        assert body["total"] == 1
        assert [c["label"] for c in body["characters"]] == ["Aragorn"]

    async def test_filters_by_type(
        self,
        client,
        public_template,
        owner,
        viewer,
        auth_as,
        db_session,
        wrap_in_savepoint,
    ):
        await self._make_character(db_session, owner, public_template, "Aragorn")
        await self._make_character(
            db_session, owner, public_template, "Orc Grunt", type=Character.Type.NPC
        )
        auth_as(viewer)

        response = await client.get("/characters/library", params={"type": "npc"})

        body = response.json()
        assert body["total"] == 1
        assert [c["label"] for c in body["characters"]] == ["Orc Grunt"]

    async def test_filters_by_multiple_systems(
        self,
        client,
        owner,
        viewer,
        template_creator,
        create,
        auth_as,
        db_session,
        wrap_in_savepoint,
    ):
        for system_id in ("dnd5e", "pf2e", "coc"):
            system = await create(SystemFactory, id=system_id, sort_name=system_id)
            template = await _make_template(
                db_session, template_creator, system, status=SheetTemplate.Status.PUBLIC
            )
            await self._make_character(db_session, owner, template, system_id)
        auth_as(viewer)

        response = await client.get(
            "/characters/library", params={"systems": ["dnd5e", "pf2e"]}
        )

        body = response.json()
        assert body["total"] == 2
        assert [c["label"] for c in body["characters"]] == ["dnd5e", "pf2e"]

    async def test_paginates_results(
        self,
        client,
        public_template,
        owner,
        viewer,
        auth_as,
        db_session,
        wrap_in_savepoint,
    ):
        per_page = configs.PAGINATE_PER_PAGE
        for i in range(per_page + 1):
            await self._make_character(
                db_session, owner, public_template, f"Char {i:03}"
            )
        auth_as(viewer)

        first = (await client.get("/characters/library")).json()
        second = (await client.get("/characters/library", params={"page": 2})).json()

        assert first["total"] == per_page + 1
        assert first["page"] == 1
        assert len(first["characters"]) == per_page
        assert second["page"] == 2
        assert len(second["characters"]) == 1

    async def test_clamps_page_below_one(
        self,
        client,
        public_template,
        owner,
        viewer,
        auth_as,
        db_session,
        wrap_in_savepoint,
    ):
        await self._make_character(db_session, owner, public_template, "Aragorn")
        auth_as(viewer)

        response = await client.get("/characters/library", params={"page": 0})

        assert response.status_code == 200
        body = response.json()
        assert body["page"] == 1
        assert len(body["characters"]) == 1


class TestUpdateCharacter:
    @pytest.fixture
    async def owner(self, create):
        return await create(ActivatedUserFactory)

    @pytest.fixture
    async def character(self, db_session, owner, public_template, wrap_in_savepoint):
        return await _create_character(db_session, owner, public_template, "Aragorn")

    async def test_returns_404_when_missing(self, authed_client):
        client, _user = authed_client

        response = await client.patch(
            "/characters/999999", json={"values": {"str1": 18}}
        )

        assert response.status_code == 404

    async def test_forbids_a_non_owner(self, client, character, create, auth_as):
        stranger = await create(ActivatedUserFactory)
        auth_as(stranger)

        response = await client.patch(
            f"/characters/{character.id}", json={"values": {"str1": 18}}
        )

        assert response.status_code == 403
        assert response.json()["errors"][0]["code"] == "forbidden"

    async def test_owner_saves_the_values(
        self, client, character, owner, public_template, db_session, auth_as
    ):
        auth_as(owner)
        new_values = {"str1": 18, "skl1": {"stl1": {"rnk1": 3}}}

        response = await client.patch(
            f"/characters/{character.id}", json={"values": new_values}
        )

        assert response.status_code == 200
        assert response.json()["values"] == new_values
        assert response.json()["sheet_template"]["id"] == public_template.id

        await db_session.refresh(character, ["values"])
        assert character.values == new_values

    async def test_owner_saves_the_type(
        self, client, character, owner, db_session, auth_as
    ):
        auth_as(owner)

        response = await client.patch(
            f"/characters/{character.id}", json={"type": "npc"}
        )

        assert response.status_code == 200
        assert response.json()["type"] == "npc"

        await db_session.refresh(character, ["type"])
        assert character.type == Character.Type.NPC

    async def test_saving_values_copies_the_sheet_name_onto_the_character(
        self, client, owner, system, template_creator, db_session, auth_as
    ):
        repository = SheetTemplateRepository(db_session, principal=template_creator)
        template = await repository.create(
            name="Named", system_id=system.id, layout=NAMED_TEMPLATE_LAYOUT
        )
        await repository.publish(await repository.get_draft(template.id))
        template.status = SheetTemplate.Status.PUBLIC
        await db_session.flush()
        character = await _create_character(db_session, owner, template, "Handle")
        auth_as(owner)

        response = await client.patch(
            f"/characters/{character.id}", json={"values": {"nm1": "Aria"}}
        )

        assert response.status_code == 200
        assert response.json()["name"] == "Aria"
        await db_session.refresh(character, ["name"])
        assert character.name == "Aria"

    async def test_partial_update_does_not_clear_other_fields(
        self, client, character, owner, db_session, auth_as
    ):
        auth_as(owner)
        await client.patch(f"/characters/{character.id}", json={"values": {"str1": 18}})

        response = await client.patch(
            f"/characters/{character.id}", json={"label": "Strider"}
        )

        assert response.status_code == 200
        assert response.json()["label"] == "Strider"
        assert response.json()["type"] == "pc"
        assert response.json()["values"] == {"str1": 18}
        await db_session.refresh(character, ["label"])
        assert character.label == "Strider"

    async def test_rejects_values_over_the_size_cap(
        self, client, character, owner, db_session, auth_as
    ):
        auth_as(owner)

        response = await client.patch(
            f"/characters/{character.id}",
            json={"values": {"notes": "x" * MAX_VALUES_SIZE}},
        )

        assert response.status_code == 422
        assert response.json()["errors"] == [
            {
                "field": "values",
                "code": "validation_error",
                "detail": "Character values can't exceed 512 KB",
            }
        ]
        await db_session.refresh(character, ["values"])
        assert character.values is None

    async def test_rejects_a_blank_label(
        self, client, character, owner, db_session, auth_as
    ):
        label = character.label
        auth_as(owner)

        response = await client.patch(
            f"/characters/{character.id}", json={"label": "  "}
        )

        assert response.status_code == 422
        assert response.json()["errors"][0]["detail"] == "Label is required."
        await db_session.refresh(character, ["label"])
        assert character.label == label

    async def test_a_body_level_422_has_no_field(
        self, client, character, owner, auth_as
    ):
        auth_as(owner)

        # Not an object, so the error is about the body itself: its location
        # is just "body", which leaves nothing to name as the field.
        response = await client.patch(f"/characters/{character.id}", json=["label"])

        assert response.status_code == 422
        [error] = response.json()["errors"]
        assert "field" not in error
        assert error["code"] == "validation_error"

    async def test_rejects_values_the_template_doesnt_define(
        self, client, character, owner, db_session, auth_as
    ):
        auth_as(owner)

        response = await client.patch(
            f"/characters/{character.id}", json={"values": {"nope": 1}}
        )

        assert response.status_code == 400
        error = response.json()["errors"][0]
        assert error["code"] == "validation_error"
        assert "'nope'" in error["detail"]
        await db_session.refresh(character, ["values"])
        assert character.values is None

    async def test_keeps_values_for_fields_the_template_no_longer_has(
        self, client, character, owner, db_session, auth_as
    ):
        character.values = {"old1": "from an earlier version"}
        await db_session.flush()
        auth_as(owner)
        new_values = {"old1": "from an earlier version", "str1": 18}

        response = await client.patch(
            f"/characters/{character.id}", json={"values": new_values}
        )

        assert response.status_code == 200
        assert response.json()["values"] == new_values

    async def test_validates_values_against_the_pinned_version(
        self,
        client,
        character,
        owner,
        public_template,
        template_creator,
        db_session,
        auth_as,
    ):
        repository = SheetTemplateRepository(db_session, principal=template_creator)
        # The latest version drops the skills grid the character's version has.
        await repository.publish(
            await repository.save_draft(public_template, layout=TEMPLATE_LAYOUT_V2)
        )
        auth_as(owner)

        response = await client.patch(
            f"/characters/{character.id}",
            json={"values": {"skl1": {"stl1": {"rnk1": "3"}}}},
        )

        assert response.status_code == 200


class TestUpdateCharacterLiveValue:
    @pytest.fixture
    async def owner(self, create):
        return await create(ActivatedUserFactory)

    @pytest.fixture
    async def character(
        self, db_session, owner, system, template_creator, wrap_in_savepoint
    ):
        character = await _live_character(db_session, owner, system, template_creator)
        character.values = {"hp1": "10", "itm1": [{"qty1": "1"}, {"qty1": "2"}]}
        await db_session.flush()
        return character

    async def _patch(self, client, character, path, value):
        return await client.patch(
            f"/characters/{character.id}/live_values",
            json={"path": path, "value": value},
        )

    async def test_returns_404_when_missing(self, authed_client):
        client, _user = authed_client

        response = await client.patch(
            "/characters/999999/live_values", json={"path": ["hp1"], "value": "1"}
        )

        assert response.status_code == 404

    async def test_owner_writes_only_that_field(
        self, client, character, owner, db_session, auth_as
    ):
        auth_as(owner)

        response = await self._patch(client, character, ["hp1"], "7")

        assert response.status_code == 200
        body = response.json()
        assert body["id"] == character.id
        assert body["can_edit_live"] is True
        stored = {"hp1": "7", "itm1": [{"qty1": "1"}, {"qty1": "2"}]}
        assert body["values"] == stored
        await db_session.refresh(character, ["values"])
        assert character.values == stored

    async def test_rejects_a_write_it_cant_apply(
        self, client, character, owner, db_session, auth_as
    ):
        auth_as(owner)

        response = await self._patch(client, character, ["ac1"], "16")

        assert response.status_code == 400
        assert "isn't live" in response.json()["errors"][0]["detail"]
        await db_session.refresh(character, ["values"])
        assert character.values == {"hp1": "10", "itm1": [{"qty1": "1"}, {"qty1": "2"}]}

    async def test_rejects_values_over_the_size_cap(
        self, client, character, owner, auth_as
    ):
        auth_as(owner)

        response = await self._patch(client, character, ["hp1"], "x" * MAX_VALUES_SIZE)

        assert response.status_code == 400
        assert "can't exceed" in response.json()["errors"][0]["detail"]

    async def test_writing_the_name_field_updates_the_character_name(
        self, client, character, owner, db_session, auth_as
    ):
        auth_as(owner)

        response = await self._patch(client, character, ["nm1"], "  Aria  ")

        assert response.status_code == 200
        assert response.json()["name"] == "Aria"
        await db_session.refresh(character, ["name"])
        assert character.name == "Aria"

    async def test_an_approved_games_gm_can_write(
        self, client, character, create, auth_as, db_session, system
    ):
        gm = await create(ActivatedUserFactory)
        game = await _game_with_gm(create, db_session, system, gm)
        character.game_id = game.id
        character.approved = True
        await db_session.flush()
        auth_as(gm)

        response = await self._patch(client, character, ["hp1"], "4")

        assert response.status_code == 200
        assert response.json()["values"]["hp1"] == "4"

    @pytest.mark.parametrize("who", ["pending_gm", "stranger"])
    async def test_forbids_everyone_else(
        self, client, character, create, auth_as, db_session, system, who
    ):
        user = await create(ActivatedUserFactory)
        if who == "pending_gm":
            game = await _game_with_gm(create, db_session, system, user)
            character.game_id = game.id
            character.approved = False
            await db_session.flush()
        auth_as(user)

        response = await self._patch(client, character, ["hp1"], "4")

        assert response.status_code == 403
        await db_session.refresh(character, ["values"])
        assert character.values["hp1"] == "10"


class TestAddCharacterAvatar:
    @pytest.fixture
    async def owner(self, create):
        return await create(ActivatedUserFactory)

    @pytest.fixture
    async def character(self, db_session, owner, public_template, wrap_in_savepoint):
        return await _create_character(db_session, owner, public_template, "Aragorn")

    @pytest.fixture(autouse=True)
    def _avatars_dir(self, tmp_path, monkeypatch):
        monkeypatch.setattr(configs, "AVATARS_DIR", str(tmp_path))
        return tmp_path

    async def test_first_upload_is_primary_and_later_ones_are_not(
        self, client, character, owner, auth_as, _avatars_dir
    ):
        auth_as(owner)

        response = await client.post(
            f"/characters/{character.id}/avatar",
            files={"avatar": ("avatar.png", _make_png_bytes(), "image/png")},
        )

        assert response.status_code == 200
        body = response.json()
        assert body["success"] is True
        assert body["avatar"]["is_primary"] is True
        avatar_id = body["avatar"]["id"]
        assert body["avatar"]["url"] == (
            f"{configs.AVATARS_ROOT}/characters/{avatar_id}.png"
        )
        assert (_avatars_dir / "characters" / f"{avatar_id}.png").exists()

        response = await client.post(
            f"/characters/{character.id}/avatar",
            files={"avatar": ("avatar.png", _make_png_bytes(), "image/png")},
        )

        assert response.status_code == 200
        assert response.json()["avatar"]["is_primary"] is False

    async def test_enforces_the_max_avatar_count(
        self, client, character, owner, auth_as
    ):
        auth_as(owner)
        for _ in range(5):
            response = await client.post(
                f"/characters/{character.id}/avatar",
                files={"avatar": ("avatar.png", _make_png_bytes(), "image/png")},
            )
            assert response.status_code == 200

        response = await client.post(
            f"/characters/{character.id}/avatar",
            files={"avatar": ("avatar.png", _make_png_bytes(), "image/png")},
        )

        assert response.status_code == 400


class TestDeleteCharacterAvatar:
    @pytest.fixture
    async def owner(self, create):
        return await create(ActivatedUserFactory)

    @pytest.fixture
    async def character(self, db_session, owner, public_template, wrap_in_savepoint):
        return await _create_character(db_session, owner, public_template, "Aragorn")

    @pytest.fixture(autouse=True)
    def _avatars_dir(self, tmp_path, monkeypatch):
        monkeypatch.setattr(configs, "AVATARS_DIR", str(tmp_path))
        return tmp_path

    async def _add_avatar(self, client, character_id):
        response = await client.post(
            f"/characters/{character_id}/avatar",
            files={"avatar": ("avatar.png", _make_png_bytes(), "image/png")},
        )
        return response.json()["avatar"]

    async def test_returns_404_when_avatar_missing(
        self, client, character, owner, auth_as
    ):
        auth_as(owner)

        response = await client.delete(f"/characters/{character.id}/avatar/999999")

        assert response.status_code == 404

    async def test_deletes_the_avatar_and_its_file(
        self, client, character, owner, auth_as, _avatars_dir
    ):
        auth_as(owner)
        avatar = await self._add_avatar(client, character.id)
        avatar_path = _avatars_dir / "characters" / f"{avatar['id']}.png"
        assert avatar_path.exists()

        response = await client.delete(
            f"/characters/{character.id}/avatar/{avatar['id']}"
        )

        assert response.status_code == 200
        assert response.json() == {"success": True}
        assert not avatar_path.exists()

    async def test_promotes_another_avatar_to_primary_when_primary_is_deleted(
        self, client, character, owner, auth_as
    ):
        auth_as(owner)
        first = await self._add_avatar(client, character.id)
        second = await self._add_avatar(client, character.id)
        assert first["is_primary"] is True
        assert second["is_primary"] is False

        await client.delete(f"/characters/{character.id}/avatar/{first['id']}")

        response = await client.get(f"/characters/{character.id}")
        avatars = response.json()["avatars"]
        assert len(avatars) == 1
        assert avatars[0]["id"] == second["id"]
        assert avatars[0]["is_primary"] is True

    async def test_deleting_a_non_primary_avatar_leaves_primary_unchanged(
        self, client, character, owner, auth_as
    ):
        auth_as(owner)
        first = await self._add_avatar(client, character.id)
        second = await self._add_avatar(client, character.id)
        assert first["is_primary"] is True
        assert second["is_primary"] is False

        await client.delete(f"/characters/{character.id}/avatar/{second['id']}")

        response = await client.get(f"/characters/{character.id}")
        avatars = response.json()["avatars"]
        assert len(avatars) == 1
        assert avatars[0]["id"] == first["id"]
        assert avatars[0]["is_primary"] is True


class TestSetPrimaryCharacterAvatar:
    @pytest.fixture
    async def owner(self, create):
        return await create(ActivatedUserFactory)

    @pytest.fixture
    async def character(self, db_session, owner, public_template, wrap_in_savepoint):
        return await _create_character(db_session, owner, public_template, "Aragorn")

    @pytest.fixture(autouse=True)
    def _avatars_dir(self, tmp_path, monkeypatch):
        monkeypatch.setattr(configs, "AVATARS_DIR", str(tmp_path))
        return tmp_path

    async def _add_avatar(self, client, character_id):
        response = await client.post(
            f"/characters/{character_id}/avatar",
            files={"avatar": ("avatar.png", _make_png_bytes(), "image/png")},
        )
        return response.json()["avatar"]

    async def test_returns_404_when_avatar_missing(
        self, client, character, owner, auth_as
    ):
        auth_as(owner)

        response = await client.patch(f"/characters/{character.id}/avatar/999999")

        assert response.status_code == 404

    async def test_makes_the_target_avatar_primary_and_unsets_others(
        self, client, character, owner, auth_as
    ):
        auth_as(owner)
        first = await self._add_avatar(client, character.id)
        second = await self._add_avatar(client, character.id)
        assert first["is_primary"] is True
        assert second["is_primary"] is False

        response = await client.patch(
            f"/characters/{character.id}/avatar/{second['id']}"
        )

        assert response.status_code == 200
        assert response.json()["avatar"]["is_primary"] is True

        get_response = await client.get(f"/characters/{character.id}")
        avatars = {a["id"]: a["is_primary"] for a in get_response.json()["avatars"]}
        assert avatars[first["id"]] is False
        assert avatars[second["id"]] is True


class TestToggleCharacterLibrary:
    @pytest.fixture
    async def owner(self, create):
        return await create(ActivatedUserFactory)

    @pytest.fixture
    async def character(self, db_session, owner, public_template, wrap_in_savepoint):
        return await _create_character(db_session, owner, public_template, "Aragorn")

    async def test_toggles_in_and_out_of_the_library(
        self, client, character, owner, auth_as, db_session
    ):
        auth_as(owner)
        assert character.in_library is False

        response = await client.patch(f"/characters/{character.id}/toggle_library")
        assert response.status_code == 204
        await db_session.refresh(character, ["in_library"])
        assert character.in_library is True

        response = await client.patch(f"/characters/{character.id}/toggle_library")
        assert response.status_code == 204
        await db_session.refresh(character, ["in_library"])
        assert character.in_library is False


class TestToggleCharacterFavorite:
    @pytest.fixture
    async def owner(self, create):
        return await create(ActivatedUserFactory)

    @pytest.fixture
    async def viewer(self, create):
        return await create(ActivatedUserFactory)

    @pytest.fixture
    async def character(self, db_session, owner, public_template, wrap_in_savepoint):
        return await _create_character(db_session, owner, public_template, "Aragorn")

    async def _favorite_user_ids(self, db_session, character):
        rows = await db_session.scalars(
            select(CharacterFavorite.user_id).where(
                CharacterFavorite.character_id == character.id
            )
        )
        return set(rows)

    async def test_returns_404_when_missing(self, authed_client):
        client, _user = authed_client

        response = await client.patch("/characters/999999/toggle_favorite")

        assert response.status_code == 404

    async def test_forbids_favoriting_a_private_character_of_another_user(
        self, client, character, viewer, auth_as, db_session
    ):
        auth_as(viewer)

        response = await client.patch(f"/characters/{character.id}/toggle_favorite")

        assert response.status_code == 403
        assert await self._favorite_user_ids(db_session, character) == set()

    async def test_owner_can_favorite_their_own_private_character(
        self, client, character, owner, auth_as, db_session
    ):
        auth_as(owner)

        response = await client.patch(f"/characters/{character.id}/toggle_favorite")

        assert response.status_code == 200
        assert response.json() == {"favorited": True}
        assert await self._favorite_user_ids(db_session, character) == {owner.id}

    async def test_toggles_on_and_off_for_a_library_character(
        self, client, character, owner, viewer, auth_as, db_session
    ):
        character.in_library = True
        db_session.add(CharacterFavorite(user_id=owner.id, character_id=character.id))
        await db_session.flush()
        auth_as(viewer)

        response = await client.patch(f"/characters/{character.id}/toggle_favorite")
        assert response.status_code == 200
        assert response.json() == {"favorited": True}
        assert await self._favorite_user_ids(db_session, character) == {
            owner.id,
            viewer.id,
        }

        response = await client.patch(f"/characters/{character.id}/toggle_favorite")
        assert response.status_code == 200
        assert response.json() == {"favorited": False}
        assert await self._favorite_user_ids(db_session, character) == {owner.id}


class TestDeleteCharacter:
    @pytest.fixture
    async def owner(self, create):
        return await create(ActivatedUserFactory)

    @pytest.fixture
    async def character(self, db_session, owner, public_template, wrap_in_savepoint):
        character = await _create_character(
            db_session, owner, public_template, "Aragorn"
        )
        character.in_library = True
        await db_session.flush()
        return character

    async def test_soft_deletes_and_clears_library_and_favorites(
        self, client, character, owner, create, auth_as, db_session
    ):
        other = await create(ActivatedUserFactory)
        db_session.add_all(
            [
                CharacterFavorite(user_id=owner.id, character_id=character.id),
                CharacterFavorite(user_id=other.id, character_id=character.id),
            ]
        )
        await db_session.flush()
        auth_as(owner)

        response = await client.delete(f"/characters/{character.id}")

        assert response.status_code == 204
        row = await db_session.scalar(
            select(Character)
            .where(Character.id == character.id)
            .execution_options(skip_filter=True, populate_existing=True)
        )
        assert row is not None
        assert row.deleted is not None
        assert row.in_library is False
        favorites = await db_session.scalars(
            select(CharacterFavorite).where(
                CharacterFavorite.character_id == character.id
            )
        )
        assert favorites.all() == []

    async def test_deleted_character_is_no_longer_fetchable(
        self, client, character, owner, auth_as
    ):
        auth_as(owner)
        await client.delete(f"/characters/{character.id}")

        response = await client.get(f"/characters/{character.id}")

        assert response.status_code == 404


# `TEMPLATE_LAYOUT` without the skills grid, then with a field added back.
TEMPLATE_LAYOUT_V2 = {**TEMPLATE_LAYOUT, "elements": TEMPLATE_LAYOUT["elements"][:2]}
TEMPLATE_LAYOUT_V3 = {
    **TEMPLATE_LAYOUT,
    "elements": [*TEMPLATE_LAYOUT_V2["elements"], {"type": "input", "name": "dex"}],
}


class TestCharacterTemplateMoves:
    """Upgrading (a newer version of the character's template) and changing (a
    version of a copy of it)."""

    @pytest.fixture
    async def owner(self, create):
        return await create(ActivatedUserFactory)

    @pytest.fixture
    async def copier(self, create):
        return await create(ActivatedUserFactory)

    @pytest.fixture
    async def character(self, db_session, owner, template_creator, public_template):
        """On v1 of `public_template`, which has since published v2 and v3."""
        character = await _create_character(db_session, owner, public_template, "Arya")
        await self._publish(
            db_session, template_creator, public_template, TEMPLATE_LAYOUT_V2
        )
        await self._publish(
            db_session, template_creator, public_template, TEMPLATE_LAYOUT_V3
        )
        return character

    async def _publish(self, db_session, user, template, layout):
        repository = SheetTemplateRepository(db_session, principal=user)
        return await repository.publish(
            await repository.save_draft(template, layout=layout)
        )

    async def _copy(
        self,
        db_session,
        user,
        template,
        *,
        status=SheetTemplate.Status.PUBLIC,
        publish=True,
    ):
        repository = SheetTemplateRepository(db_session, principal=user)
        version = await repository.get_latest_published(template.id)
        copied = await repository.create_copy(template, version, publish=publish)
        copied.status = status
        await db_session.flush()
        return copied

    async def _pinned(self, db_session, character):
        return await db_session.scalar(
            select(Character)
            .where(Character.id == character.id)
            .execution_options(populate_existing=True)
        )

    async def test_options_list_newer_versions_newest_first(
        self, client, character, owner, auth_as
    ):
        auth_as(owner)

        response = await client.get(f"/characters/{character.id}/template_moves")

        assert response.status_code == 200
        assert [v["number"] for v in response.json()["versions"]] == [3, 2]
        assert response.json()["copies"] == []

    async def test_options_list_visible_published_copies_at_any_depth(
        self, client, character, owner, copier, public_template, db_session, auth_as
    ):
        public_copy = await self._copy(db_session, copier, public_template)
        deleted_copy = await self._copy(db_session, copier, public_template)
        copy_of_deleted = await self._copy(db_session, copier, deleted_copy)
        await SheetTemplateRepository(db_session, principal=copier).delete(deleted_copy)
        own_private_copy = await self._copy(
            db_session, owner, public_template, status=SheetTemplate.Status.PRIVATE
        )
        await self._copy(
            db_session, copier, public_template, status=SheetTemplate.Status.PRIVATE
        )
        await self._copy(db_session, copier, public_template, publish=False)
        official_copy = await self._copy(
            db_session, copier, public_template, status=SheetTemplate.Status.OFFICIAL
        )
        auth_as(owner)

        response = await client.get(f"/characters/{character.id}/template_moves")

        assert response.status_code == 200
        # By name: the copy of a copy is "Fighter (Copy) (Copy)".
        assert [c["id"] for c in response.json()["copies"]] == [
            public_copy.id,
            own_private_copy.id,
            official_copy.id,
            copy_of_deleted.id,
        ]

    async def test_a_deleted_template_offers_only_its_copies(
        self,
        client,
        character,
        owner,
        copier,
        template_creator,
        public_template,
        db_session,
        auth_as,
    ):
        public_copy = await self._copy(db_session, copier, public_template)
        await SheetTemplateRepository(db_session, principal=template_creator).delete(
            public_template
        )
        auth_as(owner)

        response = await client.get(f"/characters/{character.id}/template_moves")

        assert response.status_code == 200
        assert response.json()["versions"] == []
        assert [c["id"] for c in response.json()["copies"]] == [public_copy.id]

    async def test_a_private_template_offers_no_versions_to_a_non_creator(
        self, client, character, owner, copier, public_template, db_session, auth_as
    ):
        public_copy = await self._copy(db_session, copier, public_template)
        public_template.status = SheetTemplate.Status.PRIVATE
        await db_session.flush()
        auth_as(owner)

        response = await client.get(f"/characters/{character.id}/template_moves")

        assert response.status_code == 200
        assert response.json()["versions"] == []
        assert [c["id"] for c in response.json()["copies"]] == [public_copy.id]

    async def test_preview_shows_the_target_layout_and_hidden_values(
        self, client, character, owner, public_template, db_session, auth_as
    ):
        character.values = {"str1": "16", "skl1": {"stl1": {"rnk1": "2"}}}
        await db_session.flush()
        v2 = await SheetTemplateRepository(db_session, principal=owner).get_published(
            public_template.id, 2
        )
        auth_as(owner)

        response = await client.get(
            f"/characters/{character.id}/template_moves/preview",
            params={"sheet_template_id": public_template.id, "version": 2},
        )

        assert response.status_code == 200
        assert response.json() == {
            "name": "Fighter",
            "layout": v2.layout,
            "hidden_values": [{"id": "skl1", "label": "skills"}],
        }

    async def test_upgrades_keeping_values(
        self, client, character, owner, public_template, db_session, auth_as
    ):
        character.values = {"str1": "16", "skl1": {"stl1": {"rnk1": "2"}}}
        await db_session.flush()
        auth_as(owner)

        response = await client.post(
            "/characters/template_moves",
            json={
                "character_ids": [character.id],
                "sheet_template_id": public_template.id,
                "version": 2,
            },
        )

        assert response.status_code == 204
        moved = await self._pinned(db_session, character)
        version = await SheetTemplateRepository(
            db_session, principal=owner
        ).get_version(moved.sheet_template_version_id)
        assert version.number == 2
        # The grid's values stay, though v2 dropped the grid.
        assert moved.values == {"str1": "16", "skl1": {"stl1": {"rnk1": "2"}}}

    async def test_moving_rereads_the_name_from_the_new_layout(
        self, client, owner, system, template_creator, db_session, auth_as
    ):
        repository = SheetTemplateRepository(db_session, principal=template_creator)
        template = await repository.create(
            name="Named", system_id=system.id, layout=NAMED_TEMPLATE_LAYOUT
        )
        await repository.publish(await repository.get_draft(template.id))
        template.status = SheetTemplate.Status.PUBLIC
        await db_session.flush()
        character = await _create_character(db_session, owner, template, "Handle")
        await self._publish(
            db_session,
            template_creator,
            template,
            {
                "schema_version": 1,
                "elements": [{"type": "input", "name": "name", "id": "nm2"}],
            },
        )
        character.values = {"nm1": "Arya", "nm2": "No One"}
        character.name = "Arya"
        await db_session.flush()
        auth_as(owner)

        response = await client.post(
            "/characters/template_moves",
            json={
                "character_ids": [character.id],
                "sheet_template_id": template.id,
                "version": 2,
            },
        )

        assert response.status_code == 204
        moved = await self._pinned(db_session, character)
        assert moved.name == "No One"

    async def test_changes_to_a_copy(
        self, client, character, owner, copier, public_template, db_session, auth_as
    ):
        public_copy = await self._copy(db_session, copier, public_template)
        auth_as(owner)

        response = await client.post(
            "/characters/template_moves",
            json={
                "character_ids": [character.id],
                "sheet_template_id": public_copy.id,
                "version": 1,
            },
        )

        assert response.status_code == 204
        moved = await self._pinned(db_session, character)
        assert moved.sheet_template_id == public_copy.id

    async def test_changes_to_a_copy_of_a_deleted_copy(
        self, client, character, owner, copier, public_template, db_session, auth_as
    ):
        middle = await self._copy(db_session, copier, public_template)
        leaf = await self._copy(db_session, copier, middle)
        await SheetTemplateRepository(db_session, principal=copier).delete(middle)
        auth_as(owner)

        response = await client.post(
            "/characters/template_moves",
            json={
                "character_ids": [character.id],
                "sheet_template_id": leaf.id,
                "version": 1,
            },
        )

        assert response.status_code == 204
        moved = await self._pinned(db_session, character)
        assert moved.sheet_template_id == leaf.id

    async def test_moves_a_character_listed_twice(
        self, client, character, owner, public_template, auth_as
    ):
        auth_as(owner)

        response = await client.post(
            "/characters/template_moves",
            json={
                "character_ids": [character.id, character.id],
                "sheet_template_id": public_template.id,
                "version": 2,
            },
        )

        assert response.status_code == 204

    async def test_rejects_a_version_that_isnt_newer(
        self, client, character, owner, public_template, auth_as
    ):
        auth_as(owner)

        response = await client.post(
            "/characters/template_moves",
            json={
                "character_ids": [character.id],
                "sheet_template_id": public_template.id,
                "version": 1,
            },
        )

        assert response.status_code == 400

    async def test_rejects_moving_back_to_the_template_a_copy_came_from(
        self, client, owner, copier, public_template, db_session, auth_as
    ):
        public_copy = await self._copy(db_session, copier, public_template)
        on_copy = await _create_character(db_session, owner, public_copy, "Sansa")
        auth_as(owner)

        response = await client.post(
            "/characters/template_moves",
            json={
                "character_ids": [on_copy.id],
                "sheet_template_id": public_template.id,
                "version": 1,
            },
        )

        assert response.status_code == 400

    async def test_returns_404_for_a_deleted_target(
        self, client, character, owner, copier, public_template, db_session, auth_as
    ):
        public_copy = await self._copy(db_session, copier, public_template)
        await SheetTemplateRepository(db_session, principal=copier).delete(public_copy)
        auth_as(owner)

        response = await client.post(
            "/characters/template_moves",
            json={
                "character_ids": [character.id],
                "sheet_template_id": public_copy.id,
                "version": 1,
            },
        )

        assert response.status_code == 404

    async def test_returns_404_for_an_unpublished_version(
        self, client, character, owner, public_template, auth_as
    ):
        auth_as(owner)

        response = await client.post(
            "/characters/template_moves",
            json={
                "character_ids": [character.id],
                "sheet_template_id": public_template.id,
                "version": 4,
            },
        )

        assert response.status_code == 404

    async def test_returns_404_for_an_unknown_character(
        self, client, character, owner, public_template, auth_as
    ):
        auth_as(owner)

        response = await client.post(
            "/characters/template_moves",
            json={
                "character_ids": [character.id, 999999],
                "sheet_template_id": public_template.id,
                "version": 2,
            },
        )

        assert response.status_code == 404

    async def test_returns_404_for_a_deleted_character(
        self, client, character, owner, public_template, db_session, auth_as
    ):
        await CharacterRepository(db_session, principal=owner).delete(character)
        auth_as(owner)

        response = await client.post(
            "/characters/template_moves",
            json={
                "character_ids": [character.id],
                "sheet_template_id": public_template.id,
                "version": 2,
            },
        )

        assert response.status_code == 404

    async def test_forbids_another_users_private_copy(
        self, client, character, owner, copier, public_template, db_session, auth_as
    ):
        private_copy = await self._copy(
            db_session, copier, public_template, status=SheetTemplate.Status.PRIVATE
        )
        auth_as(owner)

        response = await client.post(
            "/characters/template_moves",
            json={
                "character_ids": [character.id],
                "sheet_template_id": private_copy.id,
                "version": 1,
            },
        )

        assert response.status_code == 403

    async def test_forbids_moving_another_users_character(
        self, client, character, copier, public_template, auth_as
    ):
        auth_as(copier)

        response = await client.post(
            "/characters/template_moves",
            json={
                "character_ids": [character.id],
                "sheet_template_id": public_template.id,
                "version": 2,
            },
        )

        assert response.status_code == 403

    async def test_moves_every_character_or_none(
        self, client, character, owner, public_template, db_session, auth_as
    ):
        on_v3 = await _create_character(db_session, owner, public_template, "Bran")
        v1_id = character.sheet_template_version_id
        auth_as(owner)

        response = await client.post(
            "/characters/template_moves",
            json={
                "character_ids": [character.id, on_v3.id],
                "sheet_template_id": public_template.id,
                "version": 2,
            },
        )

        assert response.status_code == 400
        unmoved = await self._pinned(db_session, character)
        assert unmoved.sheet_template_version_id == v1_id
