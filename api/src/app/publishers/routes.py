from fastapi import APIRouter, status

from app.database import DBSessionDependency
from app.exceptions import ConflictException, NotFoundException
from app.helpers.decorators import requires
from app.models import Publisher
from app.publishers import schemas
from app.repositories import PublisherRepository

publishers = APIRouter(prefix="/publishers")


async def get_publisher_or_404(
    publisher_repository: PublisherRepository, publisher_id: int
) -> Publisher:
    publisher = await publisher_repository.get(publisher_id)
    if publisher is None:
        raise NotFoundException("Publisher not found")
    return publisher


def publisher_data(publisher: Publisher, system_count: int) -> dict:
    return {
        "id": publisher.id,
        "name": publisher.name,
        "website": publisher.website,
        "system_count": system_count,
    }


@publishers.get("", response_model=list[schemas.PublisherData])
@requires("manage_systems")
async def get_publishers(db_session: DBSessionDependency):
    rows = await PublisherRepository(db_session).get_all_with_system_counts()
    return [publisher_data(publisher, count) for publisher, count in rows]


@publishers.post(
    "", response_model=schemas.PublisherData, status_code=status.HTTP_201_CREATED
)
@requires("manage_systems")
async def create_publisher(
    data: schemas.PublisherInput, db_session: DBSessionDependency
):
    publisher_repository = PublisherRepository(db_session)
    if await publisher_repository.name_exists(data.name):
        raise ConflictException("A publisher with that name already exists")
    publisher = await publisher_repository.add(data.name, data.website)
    return publisher_data(publisher, 0)


@publishers.put("/{publisher_id}", response_model=schemas.PublisherData)
@requires("manage_systems")
async def update_publisher(
    publisher_id: int, data: schemas.PublisherInput, db_session: DBSessionDependency
):
    publisher_repository = PublisherRepository(db_session)
    publisher = await get_publisher_or_404(publisher_repository, publisher_id)
    if await publisher_repository.name_exists(data.name, exclude_id=publisher.id):
        raise ConflictException("A publisher with that name already exists")
    await publisher_repository.update(publisher, data.name, data.website)
    return publisher_data(
        publisher, await publisher_repository.count_systems(publisher.id)
    )


@publishers.delete("/{publisher_id}", status_code=status.HTTP_204_NO_CONTENT)
@requires("manage_systems")
async def delete_publisher(publisher_id: int, db_session: DBSessionDependency):
    publisher_repository = PublisherRepository(db_session)
    publisher = await get_publisher_or_404(publisher_repository, publisher_id)
    system_count = await publisher_repository.count_systems(publisher.id)
    if system_count:
        noun = "system" if system_count == 1 else "systems"
        raise ConflictException(
            f"This publisher is used by {system_count} {noun} and can't be deleted"
        )
    await publisher_repository.delete(publisher)
