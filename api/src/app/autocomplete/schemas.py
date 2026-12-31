from app.schema_base import SchemaBase


class SystemList(SchemaBase):
    key: str
    label: str


class SystemListsResponse(SchemaBase):
    lists: list[SystemList]


class SearchTermsResponse(SchemaBase):
    terms: list[str]
