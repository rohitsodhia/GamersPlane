from fastapi.routing import APIRoute

from app.main import create_app

# Everything not listed here requires login, enforced by
# middleware.check_authorization (tested in test_middleware.py), so adding a
# public route must be a deliberate edit to this set.
EXPECTED_PUBLIC_ROUTES = {
    ("POST", "/auth/login"),
    ("POST", "/auth/register"),
    ("POST", "/auth/resendActivation"),
    ("POST", "/auth/activate/{token}"),
    ("GET", "/auth/password_reset"),
    ("POST", "/auth/password_reset"),
    ("PATCH", "/auth/password_reset"),
    ("POST", "/contact"),
    ("GET", "/faqs"),
    ("GET", "/forums/search"),
    ("GET", "/forums/{forum_id}"),
    ("GET", "/forums/{forum_id}/breadcrumbs"),
    ("GET", "/games/"),
    ("GET", "/games/latest"),
    ("GET", "/games/{game_id}"),
    ("GET", "/link-preview/{path:path}"),
    ("GET", "/posts"),
    ("GET", "/referral_links/"),
    ("GET", "/robots.txt"),
    ("GET", "/sitemap.xml"),
    ("GET", "/sitemap-static.xml"),
    ("GET", "/sitemap-forums.xml"),
    ("GET", "/sitemap-games-{page}.xml"),
    ("GET", "/sitemap-threads-{page}.xml"),
    ("GET", "/systems/"),
    ("GET", "/systems/basic"),
    ("GET", "/threads"),
    ("GET", "/threads/search"),
    ("GET", "/threads/{thread_id}"),
    ("GET", "/tools/dice"),
    ("GET", "/users/moderators"),
    ("GET", "/users/{id}"),
}


def iter_api_routes(routes):
    # FastAPI >= 0.16x mounts each include_router() as an _IncludedRouter instead
    # of copying its routes into app.routes, so descend into the original router.
    for route in routes:
        if isinstance(route, APIRoute):
            yield route
        elif hasattr(route, "original_router"):
            yield from iter_api_routes(route.original_router.routes)


def test_only_expected_routes_are_public():
    app = create_app(init_db=False)

    public_routes = {
        (method, route.path)
        for route in iter_api_routes(app.routes)
        if getattr(route.endpoint, "is_public", False)
        for method in route.methods
    }

    assert public_routes == EXPECTED_PUBLIC_ROUTES
