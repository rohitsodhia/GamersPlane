from typing import Annotated
from urllib.parse import urlparse

from pydantic import Field, StringConstraints, field_validator

from app.schema_base import SchemaBase

SystemName = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)
]
MAX_BASICS = 20


class BasicInput(SchemaBase):
    label: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)
    ]
    url: str

    @field_validator("url", mode="before")
    @classmethod
    def clean_url(cls, value: object) -> object:
        if not isinstance(value, str):
            return value
        value = value.strip()
        parsed = urlparse(value)
        if parsed.scheme not in ("http", "https") or not parsed.netloc:
            raise ValueError("URL must be a valid http:// or https:// URL")
        if any(char.isspace() for char in value):
            raise ValueError("URL must not contain spaces")
        if len(value) > 500:
            raise ValueError("URL must be at most 500 characters")
        return value


class SystemUpdateInput(SchemaBase):
    name: SystemName
    sort_name: SystemName
    publisher_id: int
    genre_ids: list[int] = []
    basics: list[BasicInput] = Field(default=[], max_length=MAX_BASICS)
    enabled: bool = True


class SystemInput(SystemUpdateInput):
    id: str = Field(pattern=r"^[a-z0-9_]{1,20}$")


class EnabledInput(SchemaBase):
    enabled: bool


class ACPPublisherSchema(SchemaBase):
    id: int
    name: str


class ACPGenreSchema(SchemaBase):
    id: int
    genre: str


class ACPBasicSchema(SchemaBase):
    label: str
    url: str


class ACPSystemData(SchemaBase):
    id: str
    name: str
    sort_name: str
    publisher_id: int
    publisher: ACPPublisherSchema
    genres: list[ACPGenreSchema]
    basics: list[ACPBasicSchema]
    enabled: bool
    has_logo: bool
