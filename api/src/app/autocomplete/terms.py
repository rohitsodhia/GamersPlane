"""The suggestion terms a character's values hold, and how they're compared."""

import unicodedata

from app.sheet_templates.layout_scopes import Scope, scope_for

MAX_TERM_LENGTH = 100
LIST_KEY_PATTERN = r"[a-z][a-z0-9_]{0,29}"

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


def clean_term(value: str) -> tuple[str, str] | None:
    """`value` as a term's ``(name, search name)``, or None if it can't be one:
    nothing searchable, or too long."""
    # Postgres can't store NULs or lone surrogates in a varchar, and recording a
    # suggestion mustn't fail the character's save.
    printable = "".join(
        char
        for char in value
        if char.isspace() or unicodedata.category(char) not in ("Cc", "Cs")
    )
    name = " ".join(printable.split())
    search_name = normalize_search_name(name)
    if not search_name or max(len(name), len(search_name)) > MAX_TERM_LENGTH:
        return None
    return name, search_name


def has_autocomplete_fields(layout: dict) -> bool:
    def walk(scope: Scope) -> bool:
        return any(
            field.autocomplete
            or walk(field.row_scope or {})
            or any(walk(row.scope) for row in (field.rows or {}).values())
            for field in scope.values()
        )

    return walk(scope_for(layout.get("elements")))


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
                if term := clean_term(value):
                    name, search_name = term
                    terms.setdefault((field.autocomplete, search_name), name)

    if isinstance(layout, dict):
        walk(scope_for(layout.get("elements")), values)
    return terms
