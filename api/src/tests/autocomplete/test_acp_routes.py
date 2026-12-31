import pytest
from sqlalchemy import select

from app.models import AutocompleteList, AutocompleteTerm, RolePermission
from tests.factories import (
    AutocompleteListFactory,
    AutocompleteTermFactory,
    RoleFactory,
    SystemFactory,
)

Status = AutocompleteTerm.Status


@pytest.fixture
async def acp_client(authed_client, db_session):
    client, user = authed_client
    role = RoleFactory.build(owner=user)
    db_session.add(role)
    role.grant(RolePermission.ValidPermissions.MANAGE_AUTOCOMPLETE)
    user.roles.append(role)
    await db_session.flush()
    return client


@pytest.fixture
async def system(create, wrap_in_savepoint):
    return await create(SystemFactory, id="dnd5e", name="D&D 5e", sort_name="DnD 5e")


@pytest.fixture
async def skills(create, system):
    return await create(
        AutocompleteListFactory, system_id=system.id, key="skills", label="Skills"
    )


@pytest.fixture
def add_term(create, skills):
    async def _add_term(name, **kwargs):
        kwargs.setdefault("list_id", skills.id)
        return await create(AutocompleteTermFactory, name=name, **kwargs)

    return _add_term


async def _terms(client, **params):
    response = await client.get("/autocomplete/acp/terms", params=params)
    assert response.status_code == 200
    return response.json()


async def _names(client, **params):
    return [term["name"] for term in (await _terms(client, **params))["terms"]]


async def _stored(db_session, list_id):
    query = select(AutocompleteTerm).where(AutocompleteTerm.list_id == list_id)
    return {
        term.name: (term.status, term.use_count)
        for term in await db_session.scalars(query)
    }


class TestRequiresManageAutocomplete:
    # The permission check itself is covered in test_middleware.py; this guards
    # that every route actually carries @requires("manage_autocomplete").
    @pytest.mark.parametrize(
        "method, path, body",
        [
            # The GETs also show the public `/{system_id}/{list_key}` doesn't take them.
            ("GET", "/lists", None),
            ("POST", "/lists", {"system_id": "a", "key": "b", "label": "c"}),
            ("PUT", "/lists/1", {"label": "c"}),
            ("DELETE", "/lists/1", None),
            ("POST", "/lists/1/terms", {"names": []}),
            ("GET", "/terms", None),
            ("PATCH", "/terms/1", {}),
        ],
    )
    async def test_forbidden_without_permission(
        self, authed_client, method, path, body
    ):
        client, _user = authed_client

        response = await client.request(method, f"/autocomplete/acp{path}", json=body)

        assert response.status_code == 403


class TestGetLists:
    async def test_orders_by_system_then_label_with_counts(
        self, acp_client, add_term, create, skills
    ):
        first = await create(SystemFactory, id="zzz", name="Z", sort_name="Aardvark")
        other = await create(
            AutocompleteListFactory, system_id=first.id, key="items", label="Items"
        )
        feats = await create(
            AutocompleteListFactory, system_id="dnd5e", key="feats", label="Feats"
        )
        await add_term("A", status=Status.PENDING)
        await add_term("B", status=Status.APPROVED)
        await add_term("C", status=Status.APPROVED)
        for name in ("D", "E", "F"):
            await add_term(name, status=Status.REJECTED)

        response = await acp_client.get("/autocomplete/acp/lists")

        assert response.status_code == 200
        lists = response.json()
        assert [item["id"] for item in lists] == [other.id, feats.id, skills.id]
        assert lists[2] == {
            "id": skills.id,
            "system_id": "dnd5e",
            "system_name": "D&D 5e",
            "key": "skills",
            "label": "Skills",
            "pending_count": 1,
            "approved_count": 2,
            "rejected_count": 3,
        }
        assert lists[0]["approved_count"] == 0


class TestCreateList:
    async def test_creates_an_empty_list(self, acp_client, system):
        response = await acp_client.post(
            "/autocomplete/acp/lists",
            json={"system_id": system.id, "key": "skills", "label": " Skills "},
        )

        assert response.status_code == 201
        body = response.json()
        assert (body["key"], body["label"], body["pending_count"]) == (
            "skills",
            "Skills",
            0,
        )

    async def test_rejects_an_unknown_system(self, acp_client):
        response = await acp_client.post(
            "/autocomplete/acp/lists",
            json={"system_id": "nope", "key": "skills", "label": "Skills"},
        )

        assert response.status_code == 404

    async def test_rejects_the_custom_system(self, acp_client, create):
        await create(SystemFactory, id="custom")

        response = await acp_client.post(
            "/autocomplete/acp/lists",
            json={"system_id": "custom", "key": "skills", "label": "Skills"},
        )

        assert response.status_code == 409

    async def test_rejects_a_key_the_system_already_has(self, acp_client, skills):
        response = await acp_client.post(
            "/autocomplete/acp/lists",
            json={"system_id": "dnd5e", "key": "skills", "label": "Other"},
        )

        assert response.status_code == 409

    async def test_rejects_a_key_a_template_could_not_name(self, acp_client, system):
        response = await acp_client.post(
            "/autocomplete/acp/lists",
            json={"system_id": system.id, "key": "Skills", "label": "Skills"},
        )

        assert response.status_code == 422


class TestUpdateList:
    async def test_changes_only_the_label(self, acp_client, skills):
        response = await acp_client.put(
            f"/autocomplete/acp/lists/{skills.id}",
            json={"label": "Proficiencies", "key": "other"},
        )

        assert response.status_code == 200
        body = response.json()
        assert (body["label"], body["key"]) == ("Proficiencies", "skills")

    async def test_unknown_list_is_404(self, acp_client):
        response = await acp_client.put(
            "/autocomplete/acp/lists/999999", json={"label": "x"}
        )

        assert response.status_code == 404


class TestDeleteList:
    async def test_deletes_the_list_and_its_terms(
        self, acp_client, add_term, skills, db_session
    ):
        list_id = skills.id
        await add_term("Stealth")

        response = await acp_client.delete(f"/autocomplete/acp/lists/{list_id}")

        assert response.status_code == 204
        assert await _stored(db_session, list_id) == {}
        query = select(AutocompleteList.id).where(AutocompleteList.id == list_id)
        assert await db_session.scalar(query) is None


class TestGetTerms:
    async def test_defaults_to_pending_by_use_then_name(
        self, acp_client, add_term, skills
    ):
        await add_term("beta", status=Status.PENDING, use_count=1)
        await add_term("Alpha", status=Status.PENDING, use_count=1)
        await add_term("Common", status=Status.PENDING, use_count=9)
        await add_term("Approved", status=Status.APPROVED, use_count=99)

        body = await _terms(acp_client)

        assert [term["name"] for term in body["terms"]] == ["Common", "Alpha", "beta"]
        assert body["total"] == 3
        assert body["terms"][0] == {
            "id": body["terms"][0]["id"],
            "name": "Common",
            "status": "pending",
            "use_count": 9,
            "list_id": skills.id,
            "list_label": "Skills",
            "system_id": "dnd5e",
            "system_name": "D&D 5e",
        }
        assert await _names(acp_client, status="approved") == ["Approved"]
        assert await _names(acp_client, sort="name") == ["Alpha", "beta", "Common"]

    async def test_filters_by_system_and_list(
        self, acp_client, add_term, create, skills
    ):
        other = await create(SystemFactory, id="pf")
        other_list = await create(AutocompleteListFactory, system_id=other.id)
        feats = await create(AutocompleteListFactory, system_id="dnd5e")
        await add_term("Skill")
        await add_term("Feat", list_id=feats.id)
        await add_term("Elsewhere", list_id=other_list.id)

        filters = {"status": "approved", "sort": "name"}
        assert await _names(acp_client, system_id="dnd5e", **filters) == [
            "Feat",
            "Skill",
        ]
        assert await _names(acp_client, list_id=feats.id, **filters) == ["Feat"]

    @pytest.mark.parametrize(
        "search, expected",
        [
            ("THÍEVES-tool", ["Thieves' Tools"]),
            ("%_", []),
            ("   ", ["Stealth", "Thieves' Tools"]),
        ],
        ids=["normalized", "nothing-searchable", "blank"],
    )
    async def test_searches_by_normalized_name(
        self, acp_client, add_term, search, expected
    ):
        await add_term("Thieves' Tools")
        await add_term("Stealth")

        assert await _names(acp_client, status="approved", search=search) == expected

    async def test_pages_with_the_full_total(self, acp_client, add_term):
        for index in range(26):
            await add_term(f"Lore {index:02}")

        body = await _terms(acp_client, status="approved", page=2)

        assert [term["name"] for term in body["terms"]] == ["Lore 25"]
        assert body["total"] == 26
        first = await _names(acp_client, status="approved", page=0)
        assert first[0] == "Lore 00"


class TestUpdateTerm:
    async def test_changes_the_status(self, acp_client, add_term):
        term = await add_term("Stealth", status=Status.REJECTED)

        response = await acp_client.patch(
            f"/autocomplete/acp/terms/{term.id}", json={"status": "approved"}
        )

        assert response.status_code == 200
        assert response.json()["status"] == "approved"
        assert response.json()["name"] == "Stealth"

    async def test_a_new_name_is_a_new_term_and_the_old_one_is_rejected(
        self, acp_client, add_term, skills, db_session
    ):
        term = await add_term("Stelth", status=Status.PENDING, use_count=2)

        response = await acp_client.patch(
            f"/autocomplete/acp/terms/{term.id}", json={"name": " Stealth "}
        )

        assert response.status_code == 200
        body = response.json()
        assert body["id"] != term.id
        assert (body["name"], body["status"]) == ("Stealth", "approved")
        assert await _stored(db_session, skills.id) == {
            "Stelth": (Status.REJECTED, 2),
            "Stealth": (Status.APPROVED, 0),
        }

    async def test_a_new_name_already_in_the_list_uses_that_term(
        self, acp_client, add_term, skills, db_session
    ):
        existing = await add_term("Perception", use_count=5)
        term = await add_term("Percepton", status=Status.PENDING, use_count=1)

        response = await acp_client.patch(
            f"/autocomplete/acp/terms/{term.id}", json={"name": "perception"}
        )

        assert response.status_code == 200
        assert response.json()["id"] == existing.id
        assert await _stored(db_session, skills.id) == {
            "Perception": (Status.APPROVED, 5),
            "Percepton": (Status.REJECTED, 1),
        }

    async def test_fixes_capitalization_in_place(
        self, acp_client, add_term, skills, db_session
    ):
        term = await add_term("stealth", status=Status.PENDING, use_count=3)

        response = await acp_client.patch(
            f"/autocomplete/acp/terms/{term.id}",
            json={"name": "Stealth", "status": "approved"},
        )

        assert response.status_code == 200
        assert await _stored(db_session, skills.id) == {"Stealth": (Status.APPROVED, 3)}

    async def test_rejects_an_unsearchable_name(self, acp_client, add_term):
        term = await add_term("Stealth")

        response = await acp_client.patch(
            f"/autocomplete/acp/terms/{term.id}", json={"name": "!!"}
        )

        assert response.status_code == 400

    async def test_unknown_term_is_404(self, acp_client):
        response = await acp_client.patch("/autocomplete/acp/terms/999999", json={})

        assert response.status_code == 404


class TestAddTerms:
    async def test_adds_and_approves(self, acp_client, add_term, skills, db_session):
        await add_term("arcana", status=Status.PENDING, use_count=4)
        await add_term("history", status=Status.REJECTED, use_count=2)
        await add_term("Nature", use_count=7)

        response = await acp_client.post(
            f"/autocomplete/acp/lists/{skills.id}/terms",
            json={
                "names": [
                    "Arcana",
                    "History",
                    "NATURE",
                    "  Sleight  of Hand ",
                    "SLEIGHT of hand",
                ]
            },
        )

        assert response.status_code == 200
        assert response.json() == {"added": 1, "approved": 2, "unchanged": 1}
        assert await _stored(db_session, skills.id) == {
            "Arcana": (Status.APPROVED, 4),
            "History": (Status.APPROVED, 2),
            "Nature": (Status.APPROVED, 7),
            "Sleight of Hand": (Status.APPROVED, 0),
        }

    async def test_one_bad_name_rejects_them_all(self, acp_client, skills, db_session):
        response = await acp_client.post(
            f"/autocomplete/acp/lists/{skills.id}/terms",
            json={"names": ["Arcana", "---"]},
        )

        assert response.status_code == 400
        assert "---" in response.json()["errors"][0]["detail"]
        assert await _stored(db_session, skills.id) == {}

    async def test_rejects_more_than_500_names(self, acp_client, skills):
        response = await acp_client.post(
            f"/autocomplete/acp/lists/{skills.id}/terms",
            json={"names": [f"Term {n}" for n in range(501)]},
        )

        assert response.status_code == 422
