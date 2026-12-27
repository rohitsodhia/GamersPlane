from datetime import datetime
from xml.etree import ElementTree

from fastapi import APIRouter, Response
from sqlalchemy import func, select

from app.configs import configs
from app.database import DBSessionDependency
from app.exceptions import NotFoundException
from app.forums.functions import SITE_ROOT_SUMMARY, guest_readable_forum_ids
from app.helpers.decorators import public
from app.models import Game, Thread
from app.repositories.forum_repository import SITE_ROOT_FORUM_ID

seo = APIRouter()

# Sitemap files are capped at 50,000 URLs. Read at call time so tests can shrink it.
SITEMAP_PAGE_SIZE = 50_000
SITEMAP_NAMESPACE = "http://www.sitemaps.org/schemas/sitemap/0.9"

# Path -> (title, description). Keep in step with the `pageHead(...)` calls under
# frontend/src/routes/; the title and description are duplicated there.
STATIC_PAGES: dict[str, tuple[str | None, str]] = {
    "/": (
        None,
        "Your place to play tabletop RPGs by post. Join a game or run your own on Gamers' Plane, with all the tools you need to play built in, except you!",
    ),
    "/about": (
        "About",
        "How and why Gamers' Plane started: a play-by-post RPG site built by a gamer for gamers.",
    ),
    "/faqs": (
        "FAQs",
        "Answers to common questions about playing, running games, characters, and posting on Gamers' Plane.",
    ),
    "/systems": (
        "Systems",
        "The tabletop RPG systems you can play on Gamers' Plane, from D&D to indie games. More are added all the time.",
    ),
    "/community-guidelines": (
        "Community Guidelines",
        "The rules that keep Gamers' Plane welcoming: how to treat other players, what not to post, and how moderation works.",
    ),
    "/privacy-policy": (
        "Privacy Policy",
        "What data Gamers' Plane collects, how it's used, and your choices about it.",
    ),
    "/contact": (
        "Contact Us",
        "Get in touch with the Gamers' Plane team with questions, feedback, or problems.",
    ),
    "/forums": ("Forums", SITE_ROOT_SUMMARY),
    "/games/list": (
        "Browse Games",
        "Browse play-by-post tabletop RPG games on Gamers' Plane and find one that's recruiting players.",
    ),
    "/characters/library": (
        "Character Library",
        "Browse characters players have shared on Gamers' Plane.",
    ),
    "/characters/sheet-templates/library": (
        "Character Sheet Template Library",
        "Character sheet templates for many RPG systems, shared by the Gamers' Plane community and ready to use in your games.",
    ),
    "/characters/sheet-templates/docs": (
        "Character Sheet Template Authoring Guide",
        "For those who want more fine control, the docs on how to build a character sheet template for Gamers' Plane manually: the JSON layout, fields, formulas, and styling options.",
    ),
    "/tools/dice": (
        "Dice Roller",
        "A free online dice roller for tabletop RPGs: roll any dice, keep highest or lowest, and more.",
    ),
    "/tools/cards": (
        "Card Dealer",
        "A free online card dealer for tabletop RPGs: draw from standard and game-specific decks.",
    ),
}

PRIVATE_PATHS = [
    "/acp",
    "/pms",
    "/notifications",
    "/profile",
    "/login",
    "/register",
    "/forgot-password",
    "/reset-password",
    "/activate",
    "/forums/search",
    "/forums/new-thread",
    "/forums/edit-post",
    "/forums/subscriptions",
]


def require_prod() -> None:
    if configs.ENVIRONMENT != "prod":
        raise NotFoundException()


def xml_response(root: ElementTree.Element) -> Response:
    body = ElementTree.tostring(root, encoding="utf-8", xml_declaration=True)
    return Response(content=body, media_type="application/xml")


def url_set(entries: list[tuple[str, datetime | None]]) -> Response:
    root = ElementTree.Element("urlset", xmlns=SITEMAP_NAMESPACE)
    for path, last_modified in entries:
        url = ElementTree.SubElement(root, "url")
        ElementTree.SubElement(url, "loc").text = f"{configs.HOST_NAME}{path}"
        if last_modified is not None:
            ElementTree.SubElement(url, "lastmod").text = last_modified.isoformat()
    return xml_response(root)


def page_count(total: int) -> int:
    return -(-total // SITEMAP_PAGE_SIZE)


def check_page(page: int, total: int) -> None:
    if page < 1 or page > page_count(total):
        raise NotFoundException()


async def count_games(db_session: DBSessionDependency) -> int:
    return await db_session.scalar(
        select(func.count()).select_from(Game).where(Game.public.is_(True))
    )


async def count_threads(db_session: DBSessionDependency, forum_ids: set[int]) -> int:
    return await db_session.scalar(
        select(func.count()).select_from(Thread).where(Thread.forum_id.in_(forum_ids))
    )


@seo.get("/robots.txt", include_in_schema=False)
@public
async def robots_txt():
    if configs.ENVIRONMENT != "prod":
        body = "User-agent: *\nDisallow: /\n"
    else:
        lines = ["User-agent: *", "Allow: /"]
        lines += [f"Disallow: {path}" for path in PRIVATE_PATHS]
        lines.append(f"Sitemap: {configs.HOST_NAME}/sitemap.xml")
        body = "\n".join(lines) + "\n"
    return Response(content=body, media_type="text/plain")


@seo.get("/sitemap.xml", include_in_schema=False)
@public
async def sitemap_index(db_session: DBSessionDependency):
    require_prod()
    forum_ids = await guest_readable_forum_ids(db_session)
    paths = ["/sitemap-static.xml", "/sitemap-forums.xml"]
    paths += [
        f"/sitemap-games-{page}.xml"
        for page in range(1, page_count(await count_games(db_session)) + 1)
    ]
    paths += [
        f"/sitemap-threads-{page}.xml"
        for page in range(1, page_count(await count_threads(db_session, forum_ids)) + 1)
    ]
    root = ElementTree.Element("sitemapindex", xmlns=SITEMAP_NAMESPACE)
    for path in paths:
        sitemap = ElementTree.SubElement(root, "sitemap")
        ElementTree.SubElement(sitemap, "loc").text = f"{configs.HOST_NAME}{path}"
    return xml_response(root)


@seo.get("/sitemap-static.xml", include_in_schema=False)
@public
async def sitemap_static():
    require_prod()
    return url_set([(path, None) for path in STATIC_PAGES])


@seo.get("/sitemap-forums.xml", include_in_schema=False)
@public
async def sitemap_forums(db_session: DBSessionDependency):
    require_prod()
    forum_ids = await guest_readable_forum_ids(db_session) - {SITE_ROOT_FORUM_ID}
    return url_set([(f"/forums/{forum_id}", None) for forum_id in sorted(forum_ids)])


@seo.get("/sitemap-games-{page}.xml", include_in_schema=False)
@public
async def sitemap_games(page: int, db_session: DBSessionDependency):
    require_prod()
    check_page(page, await count_games(db_session))
    rows = await db_session.execute(
        select(Game.id, Game.updated_at)
        .where(Game.public.is_(True))
        .order_by(Game.id)
        .limit(SITEMAP_PAGE_SIZE)
        .offset((page - 1) * SITEMAP_PAGE_SIZE)
    )
    return url_set([(f"/games/{game_id}", updated) for game_id, updated in rows])


@seo.get("/sitemap-threads-{page}.xml", include_in_schema=False)
@public
async def sitemap_threads(page: int, db_session: DBSessionDependency):
    require_prod()
    forum_ids = await guest_readable_forum_ids(db_session)
    check_page(page, await count_threads(db_session, forum_ids))
    rows = await db_session.execute(
        select(Thread.id, Thread.last_post_at)
        .where(Thread.forum_id.in_(forum_ids))
        .order_by(Thread.id)
        .limit(SITEMAP_PAGE_SIZE)
        .offset((page - 1) * SITEMAP_PAGE_SIZE)
    )
    return url_set([(f"/forums/thread/{thread_id}", last) for thread_id, last in rows])
