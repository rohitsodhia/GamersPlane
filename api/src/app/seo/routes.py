from datetime import datetime
from xml.etree import ElementTree

from fastapi import APIRouter, Response
from sqlalchemy import func, select

from app.configs import configs
from app.database import DBSessionDependency
from app.exceptions import NotFoundException
from app.forums.functions import guest_readable_forum_ids
from app.helpers.decorators import public
from app.models import Game, Thread
from app.repositories.forum_repository import SITE_ROOT_FORUM_ID

seo = APIRouter()

# Sitemap files are capped at 50,000 URLs. Read at call time so tests can shrink it.
SITEMAP_PAGE_SIZE = 50_000
SITEMAP_NAMESPACE = "http://www.sitemaps.org/schemas/sitemap/0.9"

STATIC_PATHS = [
    "/",
    "/about",
    "/faqs",
    "/systems",
    "/community-guidelines",
    "/privacy-policy",
    "/contact",
    "/forums",
    "/games/list",
    "/characters/library",
    "/characters/sheets/library",
    "/characters/sheets/docs",
    "/tools/dice",
    "/tools/cards",
]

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
    return url_set([(path, None) for path in STATIC_PATHS])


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
