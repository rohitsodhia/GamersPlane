from typing import Annotated

from pydantic import StringConstraints

from app.schema_base import SchemaBase


class GenreInput(SchemaBase):
    genre: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)
    ]


class GenreData(SchemaBase):
    id: int
    genre: str
