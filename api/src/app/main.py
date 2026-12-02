import logging
from contextlib import asynccontextmanager
from pathlib import Path
from random import seed

from fastapi import Depends, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware

from app import middleware
from app.auth.legacy_routes import auth as legacy_auth
from app.auth.routes import auth
from app.character_sheets.routes import character_sheets
from app.characters.routes import characters
from app.configs import configs
from app.contact.routes import contact
from app.database import (
    get_db_session,
    get_legacy_db_session,
    legacy_session_manager,
    session_manager,
)
from app.deck_types.routes import deck_types
from app.exceptions import (
    BannedException,
    ConflictException,
    ForbiddenException,
    NotFoundException,
    SuspendedException,
    ValidationError,
)
from app.faqs.routes import faqs
from app.forums.acp_routes import forums_acp
from app.forums.routes import forums
from app.gamers.legacy_routes import gamers as legacy_gamers
from app.gamers.routes import gamers
from app.games.routes import games
from app.genres.routes import genres
from app.helpers.functions import error_response
from app.me.legacy_routes import me as legacy_me
from app.me.routes import me
from app.pms.legacy_routes import pms as legacy_pms
from app.pms.routes import pms
from app.posts.routes import posts
from app.rbac.routes import rbac
from app.publishers.routes import publishers
from app.referral_links.routes import referral_links
from app.reports.routes import reports
from app.schemas import ErrorItem
from app.systems.legacy_routes import systems as legacy_systems
from app.systems.acp_routes import systems_acp
from app.systems.routes import systems
from app.threads.routes import threads
from app.tools.routes import tools
from app.users.routes import users

seed()

if configs.ENVIRONMENT == "dev":
    from icecream.builtins import install

    install()


def _request_validation_error_item(error: dict) -> ErrorItem:
    """One Pydantic request error in our `{"errors": [...]}` shape, so clients
    can show 422s the same way as every other error."""
    # A validator's own `ValueError` message reads better than Pydantic's
    # "Value error, ..." wrapper around it.
    if error["type"] == "value_error" and "error" in error.get("ctx", {}):
        detail = str(error["ctx"]["error"])
    else:
        detail = error["msg"]
    # Drop the leading "body"/"query"/"path" from the location.
    field = ".".join(str(part) for part in error["loc"][1:]) or None
    return ErrorItem(field=field, code="validation_error", detail=detail)


def create_app(init_db=True) -> FastAPI:
    # Nothing configures the root logger, which stays at WARNING; give our own
    # loggers a handler so INFO records (e.g. dev email dumps) are visible
    app_logger = logging.getLogger("app")
    if not app_logger.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(
            logging.Formatter("%(levelname)s:     %(name)s - %(message)s")
        )
        app_logger.addHandler(handler)
        app_logger.setLevel(logging.INFO)

    if init_db:
        ssh_config = {}
        if (
            configs.DATABASE_SSH_USERNAME
            and configs.DATABASE_SSH_PKEY
            and Path(configs.DATABASE_SSH_PKEY).exists()
        ):
            ssh_config = {
                "ssh_user": configs.DATABASE_SSH_USERNAME,
                "ssh_pkey": configs.DATABASE_SSH_PKEY,
            }
        session_manager.init(
            host=configs.DATABASE_HOST,
            port=configs.DATABASE_PORT,
            user=configs.DATABASE_USER,
            password=configs.DATABASE_PASSWORD,
            database=configs.DATABASE_DATABASE,
            dialect=configs.DATABASE_DIALECT,
            ssh_config=ssh_config,
        )

        legacy_ssh_config = {}
        if (
            configs.LEGACY_DATABASE_SSH_USERNAME
            and configs.LEGACY_DATABASE_SSH_PKEY
            and Path(configs.LEGACY_DATABASE_SSH_PKEY).exists()
        ):
            legacy_ssh_config = {
                "ssh_user": configs.LEGACY_DATABASE_SSH_USERNAME,
                "ssh_pkey": configs.LEGACY_DATABASE_SSH_PKEY,
            }
        legacy_session_manager.init(
            host=configs.LEGACY_DATABASE_HOST,
            port=configs.LEGACY_DATABASE_PORT,
            user=configs.LEGACY_DATABASE_USER,
            password=configs.LEGACY_DATABASE_PASSWORD,
            database=configs.LEGACY_DATABASE_DATABASE,
            dialect=configs.LEGACY_DATABASE_DIALECT,
            ssh_config=legacy_ssh_config,
        )

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        yield
        if init_db:
            if session_manager._engine is not None:
                await session_manager.close()
            if legacy_session_manager._engine is not None:
                await legacy_session_manager.close()

    is_dev = configs.ENVIRONMENT == "dev"
    app = FastAPI(
        docs_url="/docs" if is_dev else None,
        redoc_url="/redoc" if is_dev else None,
        openapi_url="/openapi.json" if is_dev else None,
        dependencies=[
            Depends(middleware.validate_jwt),
            Depends(get_db_session),
            Depends(get_legacy_db_session),
            Depends(middleware.check_authorization),
        ],
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=[configs.HOST_NAME, configs.V1_HOST_NAME],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.exception_handler(NotFoundException)
    async def not_found_exception_handler(request: Request, exc: NotFoundException):
        return error_response(
            status_code=404, errors=[ErrorItem(code="not_found", detail=str(exc))]
        )

    @app.exception_handler(ForbiddenException)
    async def forbidden_exception_handler(request: Request, exc: ForbiddenException):
        return error_response(
            status_code=403, errors=[ErrorItem(code="forbidden", detail=str(exc))]
        )

    @app.exception_handler(BannedException)
    async def banned_exception_handler(request: Request, exc: BannedException):
        return error_response(
            status_code=403, errors=[ErrorItem(code="banned", detail=str(exc))]
        )

    @app.exception_handler(SuspendedException)
    async def suspended_exception_handler(request: Request, exc: SuspendedException):
        return error_response(
            status_code=403, errors=[ErrorItem(code="suspended", detail=str(exc))]
        )

    @app.exception_handler(ValidationError)
    async def validation_error_handler(request: Request, exc: ValidationError):
        return error_response(
            status_code=400,
            errors=[ErrorItem(code="validation_error", detail=str(exc))],
        )

    @app.exception_handler(RequestValidationError)
    async def request_validation_error_handler(
        request: Request, exc: RequestValidationError
    ):
        return error_response(
            status_code=422,
            errors=[_request_validation_error_item(error) for error in exc.errors()],
        )

    @app.exception_handler(ConflictException)
    async def conflict_exception_handler(request: Request, exc: ConflictException):
        return error_response(
            status_code=409, errors=[ErrorItem(code="conflict", detail=str(exc))]
        )

    app.include_router(legacy_auth)
    app.include_router(legacy_me)
    app.include_router(legacy_gamers)
    app.include_router(legacy_pms)
    app.include_router(legacy_systems)

    app.include_router(auth)
    app.include_router(referral_links)
    app.include_router(me)
    app.include_router(users)
    app.include_router(gamers)
    app.include_router(systems)
    app.include_router(systems_acp)
    app.include_router(genres)
    app.include_router(pms)
    app.include_router(forums)
    app.include_router(forums_acp)
    app.include_router(threads)
    app.include_router(posts)
    app.include_router(tools)
    app.include_router(games)
    app.include_router(deck_types)
    app.include_router(rbac)
    app.include_router(character_sheets)
    app.include_router(characters)
    app.include_router(contact)
    app.include_router(faqs)
    app.include_router(publishers)
    app.include_router(reports)

    return app
