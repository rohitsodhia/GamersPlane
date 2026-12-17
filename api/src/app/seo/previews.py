import re
from html import escape

from fastapi import APIRouter, Response

from app.configs import configs
from app.database import DBSessionDependency
from app.forums.functions import forum_summary
from app.forums.permissions import ForumPermissions, Verbs
from app.games.functions import game_summary
from app.helpers.decorators import public
from app.models import Forum
from app.repositories import ForumRepository, GameRepository, ThreadRepository
from app.seo.routes import STATIC_PAGES
from app.threads.functions import thread_summary

previews = APIRouter()

SITE_NAME = "Gamers' Plane"
GENERIC_CARD = (None, STATIC_PAGES["/"][1])

THREAD_PATH = re.compile(r"/forums/thread/([0-9]+)")
FORUM_PATH = re.compile(r"/forums/([0-9]+)")
GAME_PATH = re.compile(r"/games/([0-9]+)")

Card = tuple[str | None, str]


async def guest_can_read(db_session: DBSessionDependency, forum: Forum) -> bool:
    permissions = await ForumPermissions.load(db_session, None, [forum])
    return permissions.has(forum, Verbs.FORUM_READ)


async def thread_card(db_session: DBSessionDependency, thread_id: int) -> Card | None:
    thread = await ThreadRepository(db_session, principal=None).get(thread_id)
    if (
        thread is None
        or thread.first_post is None
        or not await guest_can_read(db_session, thread.forum)
    ):
        return None
    return thread.first_post.title, await thread_summary(db_session, thread)


async def forum_card(db_session: DBSessionDependency, forum_id: int) -> Card | None:
    if forum_id == 0:
        return STATIC_PAGES["/forums"]
    forum = await ForumRepository(db_session, principal=None).get(forum_id)
    if forum is None or not await guest_can_read(db_session, forum):
        return None
    return forum.title, forum_summary(forum)


async def game_card(db_session: DBSessionDependency, game_id: int) -> Card | None:
    game = await GameRepository(db_session, principal=None).get(game_id)
    if game is None or not game.public:
        return None
    return game.title, game_summary(game)


async def find_card(db_session: DBSessionDependency, path: str) -> Card | None:
    if path in STATIC_PAGES:
        return STATIC_PAGES[path]
    if match := THREAD_PATH.fullmatch(path):
        return await thread_card(db_session, int(match[1]))
    if match := FORUM_PATH.fullmatch(path):
        return await forum_card(db_session, int(match[1]))
    if match := GAME_PATH.fullmatch(path):
        return await game_card(db_session, int(match[1]))
    return None


def render_card(path: str, title: str | None, description: str) -> str:
    url = escape(f"{configs.HOST_NAME}{path}")
    page_title = escape(f"{title} | {SITE_NAME}" if title else SITE_NAME)
    card_title = escape(title or SITE_NAME)
    description = escape(description)
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>{page_title}</title>
<meta name="description" content="{description}">
<meta property="og:site_name" content="{escape(SITE_NAME)}">
<meta property="og:type" content="website">
<meta property="og:title" content="{card_title}">
<meta property="og:description" content="{description}">
<meta property="og:url" content="{url}">
<meta property="og:image" content="{escape(configs.HOST_NAME)}/icon-512.png">
<meta name="twitter:card" content="summary">
<link rel="canonical" href="{url}">
</head>
<body>
<a href="{url}">{card_title}</a>
</body>
</html>
"""


@previews.get("/link-preview/{path:path}", include_in_schema=False)
@public
async def link_preview(path: str, db_session: DBSessionDependency):
    path = "/" + path.rstrip("/")
    card = await find_card(db_session, path) or GENERIC_CARD
    return Response(
        content=render_card(path, *card),
        media_type="text/html",
        headers={"Cache-Control": "public, max-age=3600"},
    )
