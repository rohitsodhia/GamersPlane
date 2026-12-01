from fastapi import APIRouter, status

from app.database import DBSessionDependency
from app.exceptions import ConflictException
from app.genres import schemas
from app.helpers.decorators import requires
from app.repositories import GenreRepository

genres = APIRouter(prefix="/genres")


@genres.get("", response_model=list[schemas.GenreData])
@requires("manage_systems")
async def get_genres(db_session: DBSessionDependency):
    return await GenreRepository(db_session).get_all()


@genres.post("", response_model=schemas.GenreData, status_code=status.HTTP_201_CREATED)
@requires("manage_systems")
async def create_genre(data: schemas.GenreInput, db_session: DBSessionDependency):
    genre_repository = GenreRepository(db_session)
    if await genre_repository.name_exists(data.genre):
        raise ConflictException("A genre with that name already exists")
    return await genre_repository.add(data.genre)
