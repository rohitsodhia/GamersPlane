"""The value scopes of a template layout -- mirrors the frontend's `scope-keys.ts`.

A scope is the template root, one repeater row template, or one grid row. Its
fields are the value-bearing nodes reachable without crossing into a nested
repeater's or grid's rows: a `repeater` / `grid` / `template_grid` is itself a field of the
enclosing scope (it owns one array / object there), but its row fields belong
to the row's own scope.

Each scope maps a field's `name` (what refs use) to the field, which carries
its `id` (the value-store key; the name when there's no id, like the
renderer). Duplicate names aren't rejected here, since drafts may hold them;
like the renderer, the first one wins.
"""

from __future__ import annotations

from collections.abc import Container
from dataclasses import dataclass
from typing import Literal

SCALAR_FIELD_TYPES = frozenset({"input", "textarea", "select", "checkbox"})

type Scope = dict[str, Field]


@dataclass(frozen=True)
class GridRow:
    id: str
    scope: Scope


@dataclass(frozen=True)
class Field:
    kind: Literal["value", "repeater", "grid"]
    id: str
    element_type: str
    # Repeater only: the scope each row's fields live in.
    row_scope: Scope | None = None
    # Grid only: row key -> that row.
    rows: dict[str, GridRow] | None = None
    # Select only: its non-blank option values.
    options: tuple[str, ...] | None = None
    # Scalar fields only: editable from the display page (`live: true`).
    live: bool = False
    # Textarea only: stores a rich-text document rather than a string.
    richtext: bool = False
    # Input only: the key of the suggestion list its value draws from.
    autocomplete: str | None = None


def scope_for(nodes: object) -> Scope:
    """The `name` -> field map for the scope whose top-level nodes are `nodes`."""
    scope: Scope = {}
    _collect(nodes, scope)
    return scope


type Address = tuple[str, ...]


def field_addresses(layout: object) -> dict[str, set[Address]]:
    """Where a character's values for each field and grid row id are stored: the
    ids of the containers above it (a repeater; a grid then a row), not counting
    repeater row indexes. A template grid's template fields have an address
    under each of its items."""
    return _addresses(layout)[0]


def _addresses(layout: object) -> tuple[dict[str, set[Address]], set[str]]:
    """`field_addresses`, and which of its ids are grid rows."""
    found: dict[str, set[Address]] = {}
    rows: set[str] = set()

    def collect(scope: Scope, at: Address) -> None:
        for field in scope.values():
            found.setdefault(field.id, set()).add(at)
            if field.kind == "repeater":
                collect(field.row_scope or {}, (*at, field.id))
            for row in (field.rows or {}).values():
                rows.add(row.id)
                found.setdefault(row.id, set()).add((*at, field.id))
                collect(row.scope, (*at, field.id, row.id))

    if isinstance(layout, dict):
        collect(scope_for(layout.get("elements")), ())
    return found, rows


def moved_ids(old_layout: dict, new_layout: dict, new_ids: Container[str]) -> set[str]:
    """The ids still in `new_layout` (`new_ids`) that have left every place
    `old_layout` stores them, so saved values won't follow. An id carried along
    by a moved container, or lost with a removed grid row, isn't listed."""
    old, rows = _addresses(old_layout)
    new = field_addresses(new_layout)
    gone = {
        field_id
        for field_id, addresses in old.items()
        if field_id in new_ids and not addresses & new.get(field_id, set())
    }

    def explained(field_id: str, address: Address) -> bool:
        now = new.get(field_id, set())
        for position, above in enumerate(address):
            tail = address[position:]
            if above in gone and any(other[-len(tail) :] == tail for other in now):
                return True
            # A removed row is listed itself, unless the field left its grid.
            if (above in rows and above not in new_ids) and (
                not now or any(other[:position] == address[:position] for other in now)
            ):
                return True
        return False

    return {
        field_id
        for field_id in gone
        if not all(explained(field_id, address) for address in old[field_id])
    }


def _collect(nodes: object, scope: Scope) -> None:
    for node in dicts(nodes):
        name = node.get("name")
        if isinstance(name, str) and name not in scope:
            field = _field_for(node, name)
            if field is not None:
                scope[name] = field
        for children in _same_scope_children(node):
            _collect(children, scope)


def _field_for(node: dict, name: str) -> Field | None:
    node_type = node.get("type")
    node_id = _id_or(node, name)
    if node_type == "select":
        return Field(
            "value",
            node_id,
            node_type,
            options=_select_options(node),
            live=node.get("live") is True,
        )
    if node_type in SCALAR_FIELD_TYPES:
        autocomplete = node.get("autocomplete") if node_type == "input" else None
        return Field(
            "value",
            node_id,
            node_type,
            live=node.get("live") is True,
            richtext=node_type == "textarea" and node.get("richtext") is True,
            autocomplete=autocomplete if isinstance(autocomplete, str) else None,
        )
    if node_type == "text" and node.get("formula") is not None:
        return Field("value", node_id, node_type)
    if node_type == "repeater":
        return Field(
            "repeater", node_id, node_type, row_scope=scope_for(node.get("content"))
        )
    if node_type in ("grid", "template_grid"):
        return Field("grid", node_id, node_type, rows=_grid_rows(node))
    return None


def _select_options(node: dict) -> tuple[str, ...]:
    """A select's option values: a bare string, or a `{value, label}`'s
    `value`. Blank ones are left out."""
    options = node.get("values")
    values = (
        option.get("value") if isinstance(option, dict) else option
        for option in (options if isinstance(options, list) else [])
    )
    return tuple(value for value in values if isinstance(value, str) and value)


def _grid_rows(node: dict) -> dict[str, GridRow]:
    """A grid's or template grid's rows, keyed by their author-facing `key`. A
    repeated key: the last one wins, like the renderer."""
    rows: dict[str, GridRow] = {}
    if node.get("type") == "template_grid":
        row_scope = scope_for(node.get("template"))
        for item in dicts(node.get("items")):
            if isinstance(item.get("key"), str):
                rows[item["key"]] = GridRow(_id_or(item, item["key"]), row_scope)
        return rows
    for child in dicts(node.get("content")):
        if child.get("type") == "grid_row" and isinstance(child.get("key"), str):
            rows[child["key"]] = GridRow(
                _id_or(child, child["key"]), scope_for(child.get("content"))
            )
    return rows


def _id_or(node: dict, fallback: str) -> str:
    node_id = node.get("id")
    return node_id if isinstance(node_id, str) and node_id else fallback


def _same_scope_children(node: dict) -> list[object]:
    """Child lists rendered in the same value scope as `node` (a repeater's or
    grid's rows are their own scopes; only headers stay in this one)."""
    node_type = node.get("type")
    if node_type == "repeater":
        return [node.get("header")]
    if node_type == "template_grid":
        return [node.get("header")]
    if node_type == "grid":
        return [
            child.get("content")
            for child in dicts(node.get("content"))
            if child.get("type") == "grid_header"
        ]
    return [node.get("content")]


def dicts(nodes: object) -> list[dict]:
    return [n for n in nodes if isinstance(n, dict)] if isinstance(nodes, list) else []
