from datetime import UTC, datetime

import pytest

from app.models import RolePermission
from tests.factories import GenreFactory, RoleFactory

Verbs = RolePermission.ValidPermissions


@pytest.fixture
async def genre_admin_client(authed_client, db_session):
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

        response = await client.get("/genres")

        assert response.status_code == 403


class TestGetGenres:
    async def test_lists_by_name_case_insensitively(self, genre_admin_client, create):
        zebra = await create(GenreFactory, genre="zebra")
        apple = await create(GenreFactory, genre="Apple")
        await create(GenreFactory, genre="Gone", deleted=datetime.now(UTC))

        response = await genre_admin_client.get("/genres")

        assert response.status_code == 200
        assert response.json() == [
            {"id": apple.id, "genre": "Apple"},
            {"id": zebra.id, "genre": "zebra"},
        ]


class TestCreateGenre:
    async def test_creates_with_trimmed_name(self, genre_admin_client):
        response = await genre_admin_client.post("/genres", json={"genre": "  Noir  "})

        assert response.status_code == 201
        assert response.json()["genre"] == "Noir"

    @pytest.mark.parametrize("genre", ["   ", "x" * 41])
    async def test_rejects_invalid_name(self, genre_admin_client, genre):
        response = await genre_admin_client.post("/genres", json={"genre": genre})

        assert response.status_code == 422

    async def test_duplicate_is_409_case_insensitive(self, genre_admin_client, create):
        await create(GenreFactory, genre="Fantasy")

        response = await genre_admin_client.post("/genres", json={"genre": " FANTASY "})

        assert response.status_code == 409
