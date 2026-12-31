from enum import Enum
from typing import Annotated

from fastapi import APIRouter, Query, status

from app.autocomplete import acp_schemas as schemas
from app.autocomplete.terms import MAX_TERM_LENGTH, clean_term, normalize_search_name
from app.database import DBSessionDependency
from app.exceptions import ConflictException, NotFoundException, ValidationError
from app.helpers.decorators import requires
from app.models import AutocompleteList, AutocompleteTerm
from app.repositories import AutocompleteRepository, SystemRepository
from app.systems.acp_routes import REQUIRED_SYSTEM_ID

autocomplete_acp = APIRouter(prefix="/autocomplete/acp")

TERMS_PER_PAGE = 25


class TermSort(str, Enum):
    USES = "uses"
    NAME = "name"


async def get_list_or_404(
    repository: AutocompleteRepository, list_id: int
) -> AutocompleteList:
    term_list = await repository.get_list(list_id)
    if term_list is None:
        raise NotFoundException("List not found")
    return term_list


def require_term(value: str) -> tuple[str, str]:
    term = clean_term(value)
    if term is None:
        raise ValidationError(
            f'"{value}" can\'t be a term: it needs a letter or number, and at most '
            f"{MAX_TERM_LENGTH} characters"
        )
    return term


@autocomplete_acp.get("/lists", response_model=list[schemas.ACPListData])
@requires("manage_autocomplete")
async def get_lists(db_session: DBSessionDependency):
    return await AutocompleteRepository(db_session).get_lists()


@autocomplete_acp.post(
    "/lists",
    response_model=schemas.ACPListData,
    status_code=status.HTTP_201_CREATED,
)
@requires("manage_autocomplete")
async def create_list(data: schemas.ListInput, db_session: DBSessionDependency):
    if await SystemRepository(db_session).get_by_id(data.system_id) is None:
        raise NotFoundException("System not found")
    if data.system_id == REQUIRED_SYSTEM_ID:
        raise ConflictException("The custom system can't have shared lists")
    repository = AutocompleteRepository(db_session)
    if await repository.get_list_keys(data.system_id, [data.key]):
        raise ConflictException(f'This system already has a "{data.key}" list')
    term_list = await repository.add_list(data.system_id, data.key, data.label)
    return await repository.get_list_data(term_list.id)


@autocomplete_acp.put("/lists/{list_id}", response_model=schemas.ACPListData)
@requires("manage_autocomplete")
async def update_list(
    list_id: int, data: schemas.ListUpdateInput, db_session: DBSessionDependency
):
    repository = AutocompleteRepository(db_session)
    term_list = await get_list_or_404(repository, list_id)
    await repository.set_list_label(term_list, data.label)
    return await repository.get_list_data(term_list.id)


@autocomplete_acp.delete("/lists/{list_id}", status_code=status.HTTP_204_NO_CONTENT)
@requires("manage_autocomplete")
async def delete_list(list_id: int, db_session: DBSessionDependency):
    repository = AutocompleteRepository(db_session)
    await repository.delete_list(await get_list_or_404(repository, list_id))


@autocomplete_acp.post(
    "/lists/{list_id}/terms", response_model=schemas.AddTermsResponse
)
@requires("manage_autocomplete")
async def add_terms(
    list_id: int, data: schemas.AddTermsInput, db_session: DBSessionDependency
):
    repository = AutocompleteRepository(db_session)
    term_list = await get_list_or_404(repository, list_id)
    names: dict[str, str] = {}
    for value in data.names:
        name, search_name = require_term(value)
        names.setdefault(search_name, name)
    return await repository.add_approved_terms(term_list.id, names)


@autocomplete_acp.get("/terms", response_model=schemas.GetTermsResponse)
@requires("manage_autocomplete")
async def get_terms(
    db_session: DBSessionDependency,
    status_filter: Annotated[
        AutocompleteTerm.Status, Query(alias="status")
    ] = AutocompleteTerm.Status.PENDING,
    system_id: str | None = None,
    list_id: int | None = None,
    search: Annotated[str, Query(max_length=MAX_TERM_LENGTH)] = "",
    sort: TermSort = TermSort.USES,
    page: int = 1,
):
    search_name = None
    if search.strip():
        search_name = normalize_search_name(search)
        if not search_name:
            return {"terms": [], "total": 0}
    terms, total = await AutocompleteRepository(db_session).get_terms(
        status_filter,
        system_id=system_id,
        list_id=list_id,
        search=search_name,
        by_name=sort == TermSort.NAME,
        page=max(page, 1),
        per_page=TERMS_PER_PAGE,
    )
    return {"terms": terms, "total": total}


@autocomplete_acp.patch("/terms/{term_id}", response_model=schemas.ACPTermData)
@requires("manage_autocomplete")
async def update_term(
    term_id: int, data: schemas.TermUpdateInput, db_session: DBSessionDependency
):
    """Changing only a name's capitals, accents, or punctuation edits the term. Any
    other new name is a different term: it's added as approved (or approved, if
    the list has it), and the old one is rejected."""
    repository = AutocompleteRepository(db_session)
    term = await repository.get_term(term_id)
    if term is None:
        raise NotFoundException("Term not found")
    name = None
    if data.name is not None:
        name, search_name = require_term(data.name)
        if search_name != term.search_name:
            return await repository.get_term_data(
                await repository.replace_term(term, name, search_name)
            )
    await repository.update_term(term, name=name, status=data.status)
    return await repository.get_term_data(term.id)
