from app.schema_base import SchemaBase


class SearchTermsResponse(SchemaBase):
    terms: list[str]
