from typing import Annotated

from fastapi import APIRouter, Query

from app.autocomplete import schemas
from app.autocomplete.terms import MAX_TERM_LENGTH, normalize_search_name
from app.database import DBSessionDependency
from app.repositories import AutocompleteRepository

autocomplete = APIRouter(prefix="/autocomplete")


@autocomplete.get("/{system_id}/{list_key}", response_model=schemas.SearchTermsResponse)
async def search_terms(
    system_id: str,
    list_key: str,
    db_session: DBSessionDependency,
    search: Annotated[str, Query(max_length=MAX_TERM_LENGTH)] = "",
):
    # An unknown list is just empty: a field naming a deleted one stays usable.
    search_name = normalize_search_name(search)
    if not search_name:
        return {"terms": []}
    terms = await AutocompleteRepository(db_session).search(
        system_id, list_key, search_name
    )
    return {"terms": terms}
