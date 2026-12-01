from fastapi import APIRouter, File, UploadFile, status

from app.database import DBSessionDependency
from app.exceptions import ConflictException, NotFoundException
from app.helpers.decorators import requires
from app.helpers.logos import (
    logo_path,
    process_logo_upload,
    read_logo_upload,
    save_logo,
)
from app.models import Genre, System
from app.repositories import GenreRepository, PublisherRepository, SystemRepository
from app.systems import acp_schemas as schemas

systems_acp = APIRouter(prefix="/systems/acp")

REQUIRED_SYSTEM_ID = "custom"


async def get_system_or_404(
    system_repository: SystemRepository, system_id: str
) -> System:
    system = await system_repository.get_with_relations(system_id)
    if system is None:
        raise NotFoundException("System not found")
    return system


async def resolve_genres(
    genre_repository: GenreRepository, genre_ids: list[int]
) -> list[Genre]:
    unique_ids = list(dict.fromkeys(genre_ids))
    genres = await genre_repository.get_by_ids(unique_ids)
    if len(genres) != len(unique_ids):
        raise NotFoundException("One or more genres not found")
    by_id = {genre.id: genre for genre in genres}
    return [by_id[genre_id] for genre_id in unique_ids]


async def check_publisher_exists(
    publisher_repository: PublisherRepository, publisher_id: int
) -> None:
    if await publisher_repository.get(publisher_id) is None:
        raise NotFoundException("Publisher not found")


def check_can_disable(system_id: str, enabled: bool) -> None:
    if system_id == REQUIRED_SYSTEM_ID and not enabled:
        raise ConflictException("The custom system can't be disabled")


@systems_acp.get("", response_model=list[schemas.ACPSystemData])
@requires("manage_systems")
async def get_systems(db_session: DBSessionDependency):
    return list(await SystemRepository(db_session).get(only_enabled=False))


@systems_acp.post(
    "", response_model=schemas.ACPSystemData, status_code=status.HTTP_201_CREATED
)
@requires("manage_systems")
async def create_system(data: schemas.SystemInput, db_session: DBSessionDependency):
    system_repository = SystemRepository(db_session)
    if await system_repository.id_taken(data.id):
        raise ConflictException("A system with that ID already exists")
    await check_publisher_exists(PublisherRepository(db_session), data.publisher_id)
    genres = await resolve_genres(GenreRepository(db_session), data.genre_ids)
    return await system_repository.add(
        id=data.id,
        name=data.name,
        sort_name=data.sort_name,
        publisher_id=data.publisher_id,
        genres=genres,
        basics=[basic.model_dump() for basic in data.basics],
        enabled=data.enabled,
    )


@systems_acp.put("/{system_id}", response_model=schemas.ACPSystemData)
@requires("manage_systems")
async def update_system(
    system_id: str, data: schemas.SystemUpdateInput, db_session: DBSessionDependency
):
    system_repository = SystemRepository(db_session)
    system = await get_system_or_404(system_repository, system_id)
    check_can_disable(system.id, data.enabled)
    await check_publisher_exists(PublisherRepository(db_session), data.publisher_id)
    genres = await resolve_genres(GenreRepository(db_session), data.genre_ids)
    return await system_repository.update(
        system,
        name=data.name,
        sort_name=data.sort_name,
        publisher_id=data.publisher_id,
        genres=genres,
        basics=[basic.model_dump() for basic in data.basics],
        enabled=data.enabled,
    )


@systems_acp.put("/{system_id}/enabled", response_model=schemas.ACPSystemData)
@requires("manage_systems")
async def set_system_enabled(
    system_id: str, data: schemas.EnabledInput, db_session: DBSessionDependency
):
    system_repository = SystemRepository(db_session)
    system = await get_system_or_404(system_repository, system_id)
    check_can_disable(system.id, data.enabled)
    return await system_repository.set_enabled(system, data.enabled)


@systems_acp.put("/{system_id}/logo", response_model=schemas.ACPSystemData)
@requires("manage_systems")
async def upload_system_logo(
    system_id: str,
    db_session: DBSessionDependency,
    logo: UploadFile = File(...),
):
    system_repository = SystemRepository(db_session)
    system = await get_system_or_404(system_repository, system_id)
    image = process_logo_upload(await read_logo_upload(logo))
    save_logo(image, logo_path(system.id))
    return await system_repository.set_has_logo(system, True)


@systems_acp.delete("/{system_id}/logo", status_code=status.HTTP_204_NO_CONTENT)
@requires("manage_systems")
async def delete_system_logo(system_id: str, db_session: DBSessionDependency):
    system_repository = SystemRepository(db_session)
    system = await get_system_or_404(system_repository, system_id)
    logo_path(system.id).unlink(missing_ok=True)
    await system_repository.set_has_logo(system, False)
