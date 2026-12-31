from typing import Annotated

from pydantic import Field, StringConstraints

from app.autocomplete.terms import LIST_KEY_PATTERN
from app.models import AutocompleteTerm
from app.schema_base import SchemaBase

ListLabel = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)
]
MAX_ADDED_TERMS = 500


class ListUpdateInput(SchemaBase):
    label: ListLabel


class ListInput(ListUpdateInput):
    system_id: str
    key: str = Field(pattern=rf"^{LIST_KEY_PATTERN}$")


class TermUpdateInput(SchemaBase):
    name: str | None = None
    status: AutocompleteTerm.Status | None = None


class AddTermsInput(SchemaBase):
    names: list[str] = Field(max_length=MAX_ADDED_TERMS)


class ACPListData(SchemaBase):
    id: int
    system_id: str
    system_name: str
    key: str
    label: str
    pending_count: int
    approved_count: int
    rejected_count: int


class ACPTermData(SchemaBase):
    id: int
    name: str
    status: AutocompleteTerm.Status
    use_count: int
    list_id: int
    list_label: str
    system_id: str
    system_name: str


class GetTermsResponse(SchemaBase):
    terms: list[ACPTermData]
    total: int


class AddTermsResponse(SchemaBase):
    added: int
    approved: int
    unchanged: int
