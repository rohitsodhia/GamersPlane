import re
from html import unescape

import pytest

from app.configs import configs
from app.seo.routes import STATIC_PAGES
from tests.conftest import SITE_ROOT_FORUM_ID
from tests.factories import ForumFactory
from tests.game_forum import make_game_forum
from tests.threads.test_routes import create_thread

HOST = "https://gamersplane.test"
GENERIC_TITLE = "Gamers' Plane"
GENERIC_DESCRIPTION = STATIC_PAGES["/"][1]


@pytest.fixture(autouse=True)
async def _open_site_root(wrap_in_savepoint, open_forums, monkeypatch):
    monkeypatch.setattr(configs, "HOST_NAME", HOST)
    await open_forums(SITE_ROOT_FORUM_ID)


def meta(html: str, key: str) -> str:
    match = re.search(rf'<meta (?:name|property)="{key}" content="([^"]*)"', html)
    assert match, key
    return unescape(match[1])


def assert_generic(response) -> None:
    assert response.status_code == 200
    assert meta(response.text, "og:title") == GENERIC_TITLE
    assert meta(response.text, "og:description") == GENERIC_DESCRIPTION


class TestLinkPreview:
    async def test_public_thread_card_has_its_title_and_summary(
        self, client, create, db_session
    ):
        forum = await create(ForumFactory, heritage=[SITE_ROOT_FORUM_ID])
        thread, first_post = await create_thread(create, db_session, forum=forum)
        first_post.title = "Welcome"
        first_post.body = {
            "type": "doc",
            "content": [
                {
                    "type": "paragraph",
                    "content": [{"type": "text", "text": "Hello all"}],
                }
            ],
        }
        await db_session.flush()

        response = await client.get(f"/link-preview/forums/thread/{thread.id}")

        assert response.status_code == 200
        assert response.headers["content-type"].startswith("text/html")
        assert response.headers["cache-control"] == "public, max-age=3600"
        assert "<title>Welcome | Gamers&#x27; Plane</title>" in response.text
        assert meta(response.text, "og:title") == "Welcome"
        assert meta(response.text, "og:description") == "Hello all"
        assert meta(response.text, "og:url") == f"{HOST}/forums/thread/{thread.id}"
        assert meta(response.text, "og:image") == f"{HOST}/icon-512.png"
        assert meta(response.text, "twitter:card") == "summary"
        assert f'<link rel="canonical" href="{HOST}/forums/thread/{thread.id}">' in (
            response.text
        )

    async def test_thread_a_guest_cannot_read_gets_the_generic_card(
        self, client, create, db_session
    ):
        forum = await create(ForumFactory, heritage=[])
        thread, _first_post = await create_thread(create, db_session, forum=forum)

        response = await client.get(f"/link-preview/forums/thread/{thread.id}")

        assert_generic(response)

    async def test_public_game_card_has_its_title(self, client, create, db_session):
        game_forum = await make_game_forum(create, db_session)

        response = await client.get(f"/link-preview/games/{game_forum.game.id}")

        assert meta(response.text, "og:title") == game_forum.game.title

    async def test_private_game_gets_the_generic_card(self, client, create, db_session):
        game_forum = await make_game_forum(create, db_session)
        game_forum.game.public = False
        await db_session.flush()

        response = await client.get(f"/link-preview/games/{game_forum.game.id}")

        assert_generic(response)
        assert game_forum.game.title not in response.text

    async def test_readable_forum_card_has_its_title(self, client, create):
        forum = await create(
            ForumFactory, title="Tavern", heritage=[SITE_ROOT_FORUM_ID]
        )

        response = await client.get(f"/link-preview/forums/{forum.id}")

        assert meta(response.text, "og:title") == "Tavern"

    async def test_forum_a_guest_cannot_read_gets_the_generic_card(
        self, client, create
    ):
        forum = await create(ForumFactory, heritage=[])

        assert_generic(await client.get(f"/link-preview/forums/{forum.id}"))

    async def test_forum_index_uses_the_static_forums_copy(self, client):
        response = await client.get("/link-preview/forums/0")

        assert meta(response.text, "og:title") == "Forums"
        assert meta(response.text, "og:description") == STATIC_PAGES["/forums"][1]

    async def test_static_page_card_uses_its_copy(self, client):
        response = await client.get("/link-preview/about")

        assert meta(response.text, "og:title") == "About"
        assert meta(response.text, "og:description") == STATIC_PAGES["/about"][1]

    async def test_unknown_path_gets_the_generic_card(self, client):
        assert_generic(await client.get("/link-preview/users/5"))

    async def test_values_are_html_escaped(self, client, create, db_session):
        forum = await create(ForumFactory, heritage=[SITE_ROOT_FORUM_ID])
        thread, first_post = await create_thread(create, db_session, forum=forum)
        first_post.title = 'A <b>"bold"</b> move'
        await db_session.flush()

        response = await client.get(f"/link-preview/forums/thread/{thread.id}")

        assert "<b>" not in response.text
        assert 'og:title" content="A &lt;b&gt;&quot;bold&quot;&lt;/b&gt; move"' in (
            response.text
        )
