from factory.alchemy import SQLAlchemyModelFactory
from factory.declarations import LazyAttribute, Sequence

from app.autocomplete.terms import normalize_search_name
from app.models import AutocompleteList, AutocompleteTerm


class AutocompleteListFactory(SQLAlchemyModelFactory):
    class Meta:  # type: ignore[misc]
        model = AutocompleteList

    key = Sequence(lambda n: f"list{n}")
    label = Sequence(lambda n: f"List {n}")


class AutocompleteTermFactory(SQLAlchemyModelFactory):
    class Meta:  # type: ignore[misc]
        model = AutocompleteTerm

    name = Sequence(lambda n: f"Term {n}")
    search_name = LazyAttribute(lambda term: normalize_search_name(term.name))
    status = AutocompleteTerm.Status.APPROVED
    use_count = 0
