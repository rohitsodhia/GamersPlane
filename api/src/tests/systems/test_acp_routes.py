import io
from datetime import UTC, datetime

import pytest
from PIL import Image

from app.configs import configs
from app.models import RolePermission
from tests.factories import GenreFactory, PublisherFactory, RoleFactory, SystemFactory

Verbs = RolePermission.ValidPermissions


@pytest.fixture
async def systems_admin_client(authed_client, db_session):
    client, user = authed_client
    role = RoleFactory.build(owner=user)
    db_session.add(role)
    role.grant(Verbs.MANAGE_SYSTEMS)
    user.roles.append(role)
    await db_session.flush()
    return client


def system_body(publisher, **overrides) -> dict:
    return {
        "id": "newsys",
        "name": "New System",
        "sort_name": "new system",
        "publisher_id": publisher.id,
        **overrides,
    }


class TestRequiresManageSystems:
    async def test_forbidden_without_permission(self, authed_client):
        client, _user = authed_client

        response = await client.get("/systems/acp")

        assert response.status_code == 403


class TestGetSystems:
    async def test_lists_all_by_sort_name_including_disabled(
        self, systems_admin_client, create
    ):
        publisher = await create(PublisherFactory, name="Paizo")
        genre = await create(GenreFactory, genre="Fantasy")
        await create(SystemFactory, id="zed", sort_name="zed")
        await create(
            SystemFactory,
            id="apple",
            name="Apple",
            sort_name="apple",
            publisher=publisher,
            genres=[genre],
            basics=[{"label": "Core", "url": "https://example.com"}],
            enabled=False,
            has_logo=True,
        )
        await create(SystemFactory, id="gone", deleted=datetime.now(UTC))

        response = await systems_admin_client.get("/systems/acp")

        assert response.status_code == 200
        body = response.json()
        assert [system["id"] for system in body] == ["apple", "zed"]
        assert body[0] == {
            "id": "apple",
            "name": "Apple",
            "sort_name": "apple",
            "publisher_id": publisher.id,
            "publisher": {"id": publisher.id, "name": "Paizo"},
            "genres": [{"id": genre.id, "genre": "Fantasy"}],
            "basics": [{"label": "Core", "url": "https://example.com"}],
            "enabled": False,
            "has_logo": True,
        }


class TestCreateSystem:
    async def test_creates_and_persists_basics_in_order(
        self, systems_admin_client, create
    ):
        publisher = await create(PublisherFactory)
        genre_a = await create(GenreFactory)
        genre_b = await create(GenreFactory)
        basics = [
            {"label": "Zebra", "url": "https://z.example.com"},
            {"label": "Apple", "url": "http://a.example.com/x"},
        ]

        response = await systems_admin_client.post(
            "/systems/acp",
            json=system_body(
                publisher,
                name="  Spaced  ",
                genre_ids=[genre_b.id, genre_a.id, genre_b.id],
                basics=[{**basics[0], "label": " Zebra "}, basics[1]],
                enabled=False,
            ),
        )

        assert response.status_code == 201
        body = response.json()
        assert body["name"] == "Spaced"
        assert body["enabled"] is False
        assert body["has_logo"] is False
        assert body["publisher"]["id"] == publisher.id
        assert {genre["id"] for genre in body["genres"]} == {genre_a.id, genre_b.id}
        assert len(body["genres"]) == 2
        assert body["basics"] == basics
        listed = (await systems_admin_client.get("/systems/acp")).json()
        assert listed[0]["basics"] == basics

    @pytest.mark.parametrize("system_id", ["Upper", "dash-ed", "", "a" * 21])
    async def test_rejects_invalid_id(self, systems_admin_client, create, system_id):
        publisher = await create(PublisherFactory)

        response = await systems_admin_client.post(
            "/systems/acp", json=system_body(publisher, id=system_id)
        )

        assert response.status_code == 422

    @pytest.mark.parametrize(
        "basics",
        [
            [{"label": "A", "url": "ftp://example.com"}],
            [{"label": "A", "url": "https://"}],
            [{"label": "A", "url": "https://exa mple.com"}],
            [{"label": "A", "url": "https://example.com/" + "a" * 500}],
            [{"label": "  ", "url": "https://example.com"}],
            [{"label": "A", "url": "https://example.com"}] * 21,
        ],
    )
    async def test_rejects_invalid_basics(self, systems_admin_client, create, basics):
        publisher = await create(PublisherFactory)

        response = await systems_admin_client.post(
            "/systems/acp", json=system_body(publisher, basics=basics)
        )

        assert response.status_code == 422

    async def test_duplicate_id_is_409(self, systems_admin_client, create):
        publisher = await create(PublisherFactory)
        await create(SystemFactory, id="newsys")

        response = await systems_admin_client.post(
            "/systems/acp", json=system_body(publisher)
        )

        assert response.status_code == 409

    async def test_id_of_soft_deleted_system_is_409(self, systems_admin_client, create):
        publisher = await create(PublisherFactory)
        await create(SystemFactory, id="newsys", deleted=datetime.now(UTC))

        response = await systems_admin_client.post(
            "/systems/acp", json=system_body(publisher)
        )

        assert response.status_code == 409

    async def test_unknown_publisher_is_404(self, systems_admin_client, create):
        publisher = await create(PublisherFactory)

        response = await systems_admin_client.post(
            "/systems/acp", json=system_body(publisher, publisher_id=publisher.id + 999)
        )

        assert response.status_code == 404
        assert "Publisher" in response.json()["errors"][0]["detail"]

    async def test_unknown_genre_is_404(self, systems_admin_client, create):
        publisher = await create(PublisherFactory)
        genre = await create(GenreFactory)

        response = await systems_admin_client.post(
            "/systems/acp",
            json=system_body(publisher, genre_ids=[genre.id, genre.id + 999]),
        )

        assert response.status_code == 404
        assert "genres" in response.json()["errors"][0]["detail"]


class TestUpdateSystem:
    async def test_replaces_fields_genres_and_basics_but_not_id(
        self, systems_admin_client, create
    ):
        old_genre = await create(GenreFactory)
        new_genre = await create(GenreFactory)
        new_publisher = await create(PublisherFactory, name="New Pub")
        await create(
            SystemFactory,
            id="dnd5",
            genres=[old_genre],
            basics=[{"label": "Old", "url": "https://old.example.com"}],
        )

        response = await systems_admin_client.put(
            "/systems/acp/dnd5",
            json={
                "id": "ignored",
                "name": "Renamed",
                "sort_name": "renamed",
                "publisher_id": new_publisher.id,
                "genre_ids": [new_genre.id],
                "basics": [{"label": "New", "url": "https://new.example.com"}],
                "enabled": False,
            },
        )

        assert response.status_code == 200
        assert response.json() == {
            "id": "dnd5",
            "name": "Renamed",
            "sort_name": "renamed",
            "publisher_id": new_publisher.id,
            "publisher": {"id": new_publisher.id, "name": "New Pub"},
            "genres": [{"id": new_genre.id, "genre": new_genre.genre}],
            "basics": [{"label": "New", "url": "https://new.example.com"}],
            "enabled": False,
            "has_logo": False,
        }

    async def test_unknown_system_is_404(self, systems_admin_client, create):
        publisher = await create(PublisherFactory)
        body = system_body(publisher)
        del body["id"]

        response = await systems_admin_client.put("/systems/acp/nope", json=body)

        assert response.status_code == 404

    async def test_custom_cannot_be_disabled(self, systems_admin_client, create):
        publisher = await create(PublisherFactory)
        await create(SystemFactory, id="custom", publisher=publisher)
        body = system_body(publisher, enabled=False)
        del body["id"]

        response = await systems_admin_client.put("/systems/acp/custom", json=body)

        assert response.status_code == 409


class TestSetEnabled:
    async def test_toggles(self, systems_admin_client, create):
        await create(SystemFactory, id="dnd5", enabled=True)

        off = await systems_admin_client.put(
            "/systems/acp/dnd5/enabled", json={"enabled": False}
        )
        on = await systems_admin_client.put(
            "/systems/acp/dnd5/enabled", json={"enabled": True}
        )

        assert off.status_code == 200
        assert off.json()["enabled"] is False
        assert on.json()["enabled"] is True

    async def test_custom_cannot_be_disabled(self, systems_admin_client, create):
        await create(SystemFactory, id="custom")

        response = await systems_admin_client.put(
            "/systems/acp/custom/enabled", json={"enabled": False}
        )

        assert response.status_code == 409


def image_bytes(image_format: str, mode: str = "RGB") -> bytes:
    buffer = io.BytesIO()
    Image.new(mode, (1200, 800), color="red").save(buffer, format=image_format)
    return buffer.getvalue()


class TestSystemLogo:
    @pytest.fixture(autouse=True)
    def logos_dir(self, tmp_path, monkeypatch):
        monkeypatch.setattr(configs, "LOGOS_DIR", str(tmp_path / "logos"))
        return tmp_path / "logos"

    async def test_upload_saves_resized_png_and_sets_flag(
        self, systems_admin_client, create, logos_dir
    ):
        await create(SystemFactory, id="dnd5")

        response = await systems_admin_client.put(
            "/systems/acp/dnd5/logo",
            files={"logo": ("x.jpg", image_bytes("JPEG"), "image/jpeg")},
        )

        assert response.status_code == 200
        assert response.json()["has_logo"] is True
        with Image.open(logos_dir / "dnd5.png") as saved:
            assert saved.format == "PNG"
            assert max(saved.size) == 600

    async def test_upload_keeps_transparency_and_replaces(
        self, systems_admin_client, create, logos_dir
    ):
        await create(SystemFactory, id="dnd5", has_logo=True)
        await systems_admin_client.put(
            "/systems/acp/dnd5/logo",
            files={"logo": ("x.jpg", image_bytes("JPEG"), "image/jpeg")},
        )

        response = await systems_admin_client.put(
            "/systems/acp/dnd5/logo",
            files={"logo": ("x.png", image_bytes("PNG", "RGBA"), "image/png")},
        )

        assert response.status_code == 200
        with Image.open(logos_dir / "dnd5.png") as saved:
            assert saved.mode == "RGBA"
        assert not list(logos_dir.glob("*.tmp"))

    async def test_cmyk_upload_is_stored_as_png_in_a_normal_mode(
        self, systems_admin_client, create, logos_dir
    ):
        await create(SystemFactory, id="dnd5")

        response = await systems_admin_client.put(
            "/systems/acp/dnd5/logo",
            files={"logo": ("x.jpg", image_bytes("JPEG", "CMYK"), "image/jpeg")},
        )

        assert response.status_code == 200
        with Image.open(logos_dir / "dnd5.png") as saved:
            assert saved.format == "PNG"
            assert saved.mode == "RGBA"

    async def test_failed_save_keeps_existing_logo_and_leaves_no_temp_file(
        self, systems_admin_client, create, logos_dir, monkeypatch
    ):
        await create(SystemFactory, id="dnd5")
        await systems_admin_client.put(
            "/systems/acp/dnd5/logo",
            files={"logo": ("x.png", image_bytes("PNG"), "image/png")},
        )
        original = (logos_dir / "dnd5.png").read_bytes()

        def failing_save(image, path):
            path.write_bytes(b"partial")
            raise OSError("disk full")

        monkeypatch.setattr("app.helpers.logos.save_image", failing_save)

        with pytest.raises(OSError, match="disk full"):
            await systems_admin_client.put(
                "/systems/acp/dnd5/logo",
                files={"logo": ("x.png", image_bytes("PNG", "RGBA"), "image/png")},
            )

        assert (logos_dir / "dnd5.png").read_bytes() == original
        assert not list(logos_dir.glob("*.tmp"))
        listed = (await systems_admin_client.get("/systems/acp")).json()
        assert listed[0]["has_logo"] is True

    async def test_invalid_file_is_400_and_leaves_flag_alone(
        self, systems_admin_client, create, logos_dir
    ):
        await create(SystemFactory, id="dnd5")

        response = await systems_admin_client.put(
            "/systems/acp/dnd5/logo",
            files={"logo": ("x.png", b"not an image", "image/png")},
        )

        assert response.status_code == 400
        assert not logos_dir.exists()
        listed = (await systems_admin_client.get("/systems/acp")).json()
        assert listed[0]["has_logo"] is False

    async def test_upload_for_unknown_system_is_404(
        self, systems_admin_client, logos_dir
    ):
        response = await systems_admin_client.put(
            "/systems/acp/nope/logo",
            files={"logo": ("x.png", image_bytes("PNG"), "image/png")},
        )

        assert response.status_code == 404
        assert not logos_dir.exists()

    async def test_delete_removes_file_and_flag(
        self, systems_admin_client, create, logos_dir
    ):
        await create(SystemFactory, id="dnd5")
        await systems_admin_client.put(
            "/systems/acp/dnd5/logo",
            files={"logo": ("x.png", image_bytes("PNG"), "image/png")},
        )

        response = await systems_admin_client.delete("/systems/acp/dnd5/logo")

        assert response.status_code == 204
        assert not (logos_dir / "dnd5.png").exists()
        listed = (await systems_admin_client.get("/systems/acp")).json()
        assert listed[0]["has_logo"] is False

    async def test_delete_without_a_file_is_fine(self, systems_admin_client, create):
        await create(SystemFactory, id="dnd5", has_logo=True)

        response = await systems_admin_client.delete("/systems/acp/dnd5/logo")

        assert response.status_code == 204
