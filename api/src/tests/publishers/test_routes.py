from datetime import UTC, datetime

import pytest

from app.models import RolePermission
from tests.factories import PublisherFactory, RoleFactory, SystemFactory

Verbs = RolePermission.ValidPermissions


@pytest.fixture
async def publisher_admin_client(authed_client, db_session):
    client, user = authed_client
    role = RoleFactory.build(owner=user)
    db_session.add(role)
    role.grant(Verbs.MANAGE_SYSTEMS)
    user.roles.append(role)
    await db_session.flush()
    return client


class TestRequiresManageSystems:
    async def test_forbidden_without_permission(self, authed_client):
        client, _user = authed_client

        response = await client.get("/publishers")

        assert response.status_code == 403


class TestGetPublishers:
    async def test_lists_by_name_with_system_counts(
        self, publisher_admin_client, create
    ):
        zebra = await create(PublisherFactory, name="zebra games")
        apple = await create(
            PublisherFactory, name="Apple Press", website="https://a.com"
        )
        await create(PublisherFactory, name="Mango")
        await create(SystemFactory, publisher=apple)
        await create(SystemFactory, publisher=apple)
        await create(SystemFactory, publisher=zebra)
        await create(PublisherFactory, name="Gone", deleted=datetime.now(UTC))

        response = await publisher_admin_client.get("/publishers")

        assert response.status_code == 200
        assert [(p["name"], p["system_count"]) for p in response.json()] == [
            ("Apple Press", 2),
            ("Mango", 0),
            ("zebra games", 1),
        ]
        assert response.json()[0] == {
            "id": apple.id,
            "name": "Apple Press",
            "website": "https://a.com",
            "system_count": 2,
        }


class TestCreatePublisher:
    async def test_creates_with_trimmed_name_and_blank_website_as_null(
        self, publisher_admin_client
    ):
        response = await publisher_admin_client.post(
            "/publishers", json={"name": "  Paizo  ", "website": "   "}
        )

        assert response.status_code == 201
        body = response.json()
        assert body["name"] == "Paizo"
        assert body["website"] is None
        assert body["system_count"] == 0
        assert isinstance(body["id"], int)

    async def test_keeps_valid_website(self, publisher_admin_client):
        response = await publisher_admin_client.post(
            "/publishers", json={"name": "Paizo", "website": " https://paizo.com/x "}
        )

        assert response.status_code == 201
        assert response.json()["website"] == "https://paizo.com/x"

    @pytest.mark.parametrize(
        "body",
        [
            {"name": "A", "website": "ftp://example.com"},
            {"name": "A", "website": "example.com"},
            {"name": "A", "website": "https://"},
            {"name": "A", "website": "https://exa mple.com"},
            {"name": "A", "website": "https://example.com/" + "a" * 200},
            {"name": "   "},
            {"name": ""},
            {"name": "x" * 41},
        ],
    )
    async def test_rejects_invalid_input(self, publisher_admin_client, body):
        response = await publisher_admin_client.post("/publishers", json=body)

        assert response.status_code == 422

    async def test_duplicate_name_is_409_case_insensitive(
        self, publisher_admin_client, create
    ):
        await create(PublisherFactory, name="Paizo")

        response = await publisher_admin_client.post(
            "/publishers", json={"name": " PAIZO "}
        )

        assert response.status_code == 409


class TestUpdatePublisher:
    async def test_updates_with_system_count(self, publisher_admin_client, create):
        publisher = await create(PublisherFactory, name="Old")
        await create(SystemFactory, publisher=publisher)

        response = await publisher_admin_client.put(
            f"/publishers/{publisher.id}",
            json={"name": "New", "website": "http://new.example"},
        )

        assert response.status_code == 200
        assert response.json() == {
            "id": publisher.id,
            "name": "New",
            "website": "http://new.example",
            "system_count": 1,
        }

    async def test_keeping_own_name_is_not_a_conflict(
        self, publisher_admin_client, create
    ):
        publisher = await create(PublisherFactory, name="Paizo")

        response = await publisher_admin_client.put(
            f"/publishers/{publisher.id}", json={"name": "PAIZO"}
        )

        assert response.status_code == 200
        assert response.json()["name"] == "PAIZO"

    async def test_rename_into_another_name_is_409(
        self, publisher_admin_client, create
    ):
        await create(PublisherFactory, name="Paizo")
        other = await create(PublisherFactory, name="Other")

        response = await publisher_admin_client.put(
            f"/publishers/{other.id}", json={"name": "paizo"}
        )

        assert response.status_code == 409

    async def test_unknown_publisher_is_404(self, publisher_admin_client):
        response = await publisher_admin_client.put(
            "/publishers/999999", json={"name": "Nope"}
        )

        assert response.status_code == 404


class TestDeletePublisher:
    async def test_deletes_unused_publisher(self, publisher_admin_client, create):
        publisher = await create(PublisherFactory, name="Unused")

        response = await publisher_admin_client.delete(f"/publishers/{publisher.id}")

        assert response.status_code == 204
        listing = await publisher_admin_client.get("/publishers")
        assert publisher.id not in [p["id"] for p in listing.json()]

    @pytest.mark.parametrize("count, phrase", [(1, "1 system "), (2, "2 systems ")])
    async def test_in_use_is_409_with_count(
        self, publisher_admin_client, create, count, phrase
    ):
        publisher = await create(PublisherFactory)
        for _ in range(count):
            await create(SystemFactory, publisher=publisher)

        response = await publisher_admin_client.delete(f"/publishers/{publisher.id}")

        assert response.status_code == 409
        assert phrase in response.text

    async def test_unknown_publisher_is_404(self, publisher_admin_client):
        response = await publisher_admin_client.delete("/publishers/999999")

        assert response.status_code == 404
