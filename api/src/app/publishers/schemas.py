from typing import Annotated
from urllib.parse import urlparse

from pydantic import StringConstraints, field_validator

from app.schema_base import SchemaBase

PublisherName = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)
]


class PublisherInput(SchemaBase):
    name: PublisherName
    website: str | None = None

    @field_validator("website", mode="before")
    @classmethod
    def clean_website(cls, value: object) -> object:
        if not isinstance(value, str):
            return value
        value = value.strip()
        if not value:
            return None
        parsed = urlparse(value)
        if parsed.scheme not in ("http", "https") or not parsed.netloc:
            raise ValueError("Website must be a valid http:// or https:// URL")
        if any(char.isspace() for char in value):
            raise ValueError("Website must not contain spaces")
        if len(value) > 200:
            raise ValueError("Website must be at most 200 characters")
        return value


class PublisherData(SchemaBase):
    id: int
    name: str
    website: str | None
    system_count: int
