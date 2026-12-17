from datetime import UTC, datetime
from xml.etree import ElementTree

import pytest

from app.configs import configs
from app.forums.functions import guest_readable_forum_ids
from app.seo import routes as seo_routes
from tests.conftest import SITE_ROOT_FORUM_ID
from tests.factories import ForumFactory, ThreadFactory
from tests.game_forum import make_game_forum

HOST = "https://gamersplane.test"
NAMESPACE = {"sm": "http://www.sitemaps.org/schemas/sitemap/0.9"}


def locs(response) -> list[str]:
    root = ElementTree.fromstring(response.content)
    return [loc.text for loc in root.iterfind(".//sm:loc", NAMESPACE)]


@pytest.fixture(autouse=True)
async def _open_site_root(wrap_in_savepoint, open_forums):
    await open_forums(SITE_ROOT_FORUM_ID)


@pytest.fixture
def prod(monkeypatch):
    monkeypatch.setattr(configs, "ENVIRONMENT", "prod")
    monkeypatch.setattr(configs, "HOST_NAME", HOST)


@pytest.fixture
async def open_forum(create):
    return await create(ForumFactory, heritage=[SITE_ROOT_FORUM_ID])


@pytest.fixture
async def closed_forum(create):
    return await create(ForumFactory, heritage=[])


class TestRobots:
    async def test_blocks_every_crawler_outside_prod(self, client):
        response = await client.get("/robots.txt")

        assert response.status_code == 200
        assert response.headers["content-type"].startswith("text/plain")
        assert response.text == "User-agent: *\nDisallow: /\n"

    async def test_prod_allows_the_site_except_private_pages_and_lists_the_sitemap(
        self, client, prod
    ):
        response = await client.get("/robots.txt")

        lines = response.text.splitlines()
        assert "Allow: /" in lines
        assert "Disallow: /" not in lines
        assert "Disallow: /acp" in lines
        assert "Disallow: /forums/search" in lines
        assert f"Sitemap: {HOST}/sitemap.xml" in lines


class TestOutsideProd:
    @pytest.mark.parametrize(
        "path", ["/sitemap.xml", "/sitemap-static.xml", "/sitemap-threads-1.xml"]
    )
    async def test_sitemap_routes_are_404(self, client, path):
        response = await client.get(path)

        assert response.status_code == 404


class TestIndex:
    async def test_lists_the_child_sitemaps(
        self, client, prod, create, db_session, open_forum
    ):
        game_forum = await make_game_forum(create, db_session)
        await create(ThreadFactory, forum=open_forum)
        await create(ThreadFactory, forum=game_forum.forum)

        response = await client.get("/sitemap.xml")

        assert response.status_code == 200
        assert response.headers["content-type"].startswith("application/xml")
        assert locs(response) == [
            f"{HOST}/sitemap-static.xml",
            f"{HOST}/sitemap-forums.xml",
            f"{HOST}/sitemap-games-1.xml",
            f"{HOST}/sitemap-threads-1.xml",
        ]

    async def test_splits_children_at_the_page_size(
        self, client, prod, monkeypatch, create, db_session, open_forum
    ):
        monkeypatch.setattr(seo_routes, "SITEMAP_PAGE_SIZE", 2)
        game_forum = await make_game_forum(create, db_session)
        await game_forum.make_game("Second")
        await game_forum.make_game("Third")
        threads = [await create(ThreadFactory, forum=open_forum) for _ in range(3)]

        index = await client.get("/sitemap.xml")
        games_1 = await client.get("/sitemap-games-1.xml")
        games_2 = await client.get("/sitemap-games-2.xml")
        threads_1 = await client.get("/sitemap-threads-1.xml")
        threads_2 = await client.get("/sitemap-threads-2.xml")

        assert locs(index)[2:] == [
            f"{HOST}/sitemap-games-1.xml",
            f"{HOST}/sitemap-games-2.xml",
            f"{HOST}/sitemap-threads-1.xml",
            f"{HOST}/sitemap-threads-2.xml",
        ]
        assert len(locs(games_1)) == 2
        assert len(locs(games_2)) == 1
        assert locs(threads_1) == [
            f"{HOST}/forums/thread/{thread.id}" for thread in threads[:2]
        ]
        assert locs(threads_2) == [f"{HOST}/forums/thread/{threads[2].id}"]


class TestStatic:
    async def test_lists_the_static_pages(self, client, prod):
        response = await client.get("/sitemap-static.xml")

        assert response.status_code == 200
        assert f"{HOST}/" in locs(response)
        assert f"{HOST}/tools/dice" in locs(response)


class TestForums:
    async def test_lists_only_guest_readable_forums_without_the_site_root(
        self, client, prod, create, open_forum, closed_forum
    ):
        await create(ForumFactory, id=SITE_ROOT_FORUM_ID, heritage=[])

        response = await client.get("/sitemap-forums.xml")

        assert locs(response) == [f"{HOST}/forums/{open_forum.id}"]


class TestGames:
    async def test_lists_public_games_only_with_their_updated_time(
        self, client, prod, create, db_session
    ):
        listed = await make_game_forum(create, db_session)
        private = await listed.make_game("Private")
        deleted = await listed.make_game("Deleted")
        private.game.public = False
        deleted.game.deleted = datetime.now(UTC)
        await db_session.flush()

        response = await client.get("/sitemap-games-1.xml")

        assert locs(response) == [f"{HOST}/games/{listed.game.id}"]
        lastmod = ElementTree.fromstring(response.content).find(
            ".//sm:lastmod", NAMESPACE
        )
        assert lastmod is not None
        assert datetime.fromisoformat(lastmod.text) == listed.game.updated_at

    async def test_a_page_past_the_end_is_404(self, client, prod, create, db_session):
        await make_game_forum(create, db_session)

        assert (await client.get("/sitemap-games-2.xml")).status_code == 404
        assert (await client.get("/sitemap-games-0.xml")).status_code == 404

    async def test_no_games_means_no_pages(self, client, prod):
        assert (await client.get("/sitemap-games-1.xml")).status_code == 404


class TestThreads:
    async def test_lists_threads_the_guest_can_read_with_their_last_post_time(
        self, client, prod, create, db_session, open_forum, closed_forum
    ):
        game_forum = await make_game_forum(create, db_session)
        private = await game_forum.make_game("Private")
        private.game.public = False
        await db_session.flush()
        last_post_at = datetime(2026, 1, 2, 3, 4, 5, tzinfo=UTC)
        in_open = await create(
            ThreadFactory, forum=open_forum, last_post_at=last_post_at
        )
        in_game = await create(ThreadFactory, forum=game_forum.forum)
        await create(ThreadFactory, forum=closed_forum)
        await create(ThreadFactory, forum=private.forum)
        await create(ThreadFactory, forum=open_forum, deleted=datetime.now(UTC))

        response = await client.get("/sitemap-threads-1.xml")

        assert locs(response) == [
            f"{HOST}/forums/thread/{in_open.id}",
            f"{HOST}/forums/thread/{in_game.id}",
        ]
        lastmods = [
            element.text
            for element in ElementTree.fromstring(response.content).iterfind(
                ".//sm:lastmod", NAMESPACE
            )
        ]
        assert [datetime.fromisoformat(value) for value in lastmods] == [last_post_at]


class TestGuestReadableForumIds:
    async def test_open_and_public_game_forums_only(
        self, db_session, create, open_forum, closed_forum
    ):
        game_forum = await make_game_forum(create, db_session)
        private = await game_forum.make_game("Private")
        private.game.public = False
        deleted = await create(
            ForumFactory, heritage=[SITE_ROOT_FORUM_ID], deleted=datetime.now(UTC)
        )
        await db_session.flush()

        readable = await guest_readable_forum_ids(db_session)

        assert open_forum.id in readable
        assert game_forum.forum.id in readable
        assert not {closed_forum.id, private.forum.id, deleted.id} & readable
