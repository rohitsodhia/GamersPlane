"""The suggestion terms a character's values hold, and how they're compared."""

import unicodedata

from app.sheet_templates.layout_scopes import Scope, scope_for

MAX_TERM_LENGTH = 100

_APOSTROPHES = frozenset("'\u2018\u2019\u02bc")


def normalize_search_name(value: str) -> str:
    """The form terms are matched and deduplicated by: no Latin accents, case, or
    punctuation. "" when nothing is left."""
    kept: list[str] = []
    keep_marks = False
    for char in unicodedata.normalize("NFKD", value).casefold():
        if unicodedata.category(char).startswith("M"):
            # Outside Latin, a mark can make a different letter (и and й).
            if keep_marks:
                kept.append(char)
        elif char not in _APOSTROPHES:
            kept.append(char if char.isalnum() else " ")
            keep_marks = char.isalpha() and not unicodedata.name(char, "").startswith(
                "LATIN"
            )
    return " ".join(unicodedata.normalize("NFC", "".join(kept)).split())


def _display_name(value: str) -> str:
    # Postgres can't store NULs or lone surrogates in a varchar, and recording a
    # suggestion mustn't fail the character's save.
    printable = "".join(
        char
        for char in value
        if char.isspace() or unicodedata.category(char) not in ("Cc", "Cs")
    )
    return " ".join(printable.split())


def collect_terms(values: object, layout: object) -> dict[tuple[str, str], str]:
    """Each term entered in an `autocomplete` field of `values`, as
    ``(list key, search name) -> name``. The first spelling of a term wins."""
    terms: dict[tuple[str, str], str] = {}

    def walk(scope: Scope, values: object) -> None:
        if not isinstance(values, dict):
            return
        for field in scope.values():
            value = values.get(field.id)
            if field.kind == "repeater":
                for row in value if isinstance(value, list) else []:
                    walk(field.row_scope or {}, row)
            elif field.kind == "grid":
                if isinstance(value, dict):
                    for row in (field.rows or {}).values():
                        walk(row.scope, value.get(row.id))
            elif field.autocomplete and isinstance(value, str):
                name = _display_name(value)
                search_name = normalize_search_name(name)
                if (
                    search_name
                    and len(name) <= MAX_TERM_LENGTH
                    and len(search_name) <= MAX_TERM_LENGTH
                ):
                    terms.setdefault((field.autocomplete, search_name), name)

    if isinstance(layout, dict):
        walk(scope_for(layout.get("elements")), values)
    return terms
