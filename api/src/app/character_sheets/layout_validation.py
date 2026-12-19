"""Structural validation for character-sheet layout documents.

The frontend renderer is lenient by design: an unknown element ``type`` or a
malformed formula renders nothing (with a dev-console warning) rather than
breaking the sheet. That is fine at render time, but it means a PATCH could
quietly persist a layout that is broken for everyone who opens the sheet later.

This module runs a shape check on the write path. It does not port every
renderer rule (per-type required keys, formula trees, the style allowlist) --
it only confirms the document matches the *general profile* of a sheet: the
top-level keys, and that every element node is an object carrying a known
``type`` with well-formed child arrays.

Anything that fails raises :class:`app.exceptions.ValidationError` with a
pointer to the offending node.
"""

from __future__ import annotations

import math
import re

from app.character_sheets.layout_scopes import SCALAR_FIELD_TYPES
from app.character_sheets.roll_template import (
    TemplateSyntaxError,
    has_single_d20,
    normalize_dice,
    parse_template,
)
from app.exceptions import ValidationError
from app.tools.dice.basic import MAX_DICE, MAX_SIDES, TERM_RE

SCHEMA_VERSION = 1

# Every element ``type`` the renderer knows (SHEET_AUTHORING.md sec. 11). Keep in
# sync with the frontend vocabulary; a type outside this set is almost always a
# typo, so we reject it rather than let the renderer silently drop the node.
KNOWN_ELEMENT_TYPES = frozenset(
    {
        "section",
        "group",
        "label",
        "header",
        "text",
        "input",
        "textarea",
        "select",
        "checkbox",
        "repeater",
        "grid",
        "template_grid",
        "grid_row",
        "grid_header",
        "list",
        "loop",
        "button",
        "collapsible",
        "collapsible-toggle",
    }
)

# Node keys that hold an ordered array of child element nodes. Other array-valued
# keys (``items`` on template_grid/loop, ``values`` on select, ``columns``,
# ``style_when``) are not element arrays and are left to the renderer.
_CHILD_ELEMENT_KEYS = ("content", "header", "template")

# Keys that belong to only one grid type; the other type rejects them so an
# old-shape or mixed-up layout fails loudly instead of rendering empty.
_GRID_ONLY_KEYS = ("items", "template", "header")
_TEMPLATE_GRID_ONLY_KEYS = ("content",)

# Guards against a pathological deeply-nested payload blowing the recursion
# limit. Real sheets nest a handful of levels; 64 is far past anything sane.
_MAX_DEPTH = 64


def validate_sheet_layout(layout: object) -> None:
    """Raise ``ValidationError`` unless ``layout`` matches the sheet profile."""

    if not isinstance(layout, dict):
        raise ValidationError("Sheet layout must be a JSON object")

    if layout.get("schema_version") != SCHEMA_VERSION:
        raise ValidationError(f"Sheet layout 'schema_version' must be {SCHEMA_VERSION}")

    if "classes" in layout and not isinstance(layout["classes"], dict):
        raise ValidationError("Sheet layout 'classes' must be a JSON object")

    elements = layout.get("elements")
    if not isinstance(elements, list):
        raise ValidationError("Sheet layout 'elements' must be an array")

    for index, node in enumerate(elements):
        _validate_node(node, path=f"elements[{index}]", depth=1)


def _validate_node(node: object, *, path: str, depth: int) -> None:
    if depth > _MAX_DEPTH:
        raise ValidationError(f"Sheet layout nests too deeply at {path}")

    if not isinstance(node, dict):
        raise ValidationError(f"Sheet element at {path} must be a JSON object")

    node_type = node.get("type")
    if not isinstance(node_type, str) or not node_type:
        raise ValidationError(f"Sheet element at {path} is missing a 'type'")

    if node_type not in KNOWN_ELEMENT_TYPES:
        raise ValidationError(f"Sheet element at {path} has unknown type '{node_type}'")

    if node_type in ("grid", "template_grid"):
        _validate_grid_keys(node_type, node, path=path)

    if node_type == "section":
        _validate_section_sizing(node, path=path)

    if "orient_children" in node:
        _validate_orient(node_type, node, path=f"{path}.orient_children")

    if "size" in node:
        _validate_size(node_type, node, path=f"{path}.size")

    if "roll" in node:
        _validate_roll(node_type, node["roll"], path=f"{path}.roll")

    if "label_roll" in node:
        if node_type != "template_grid":
            raise ValidationError(
                f"'label_roll' at {path}.label_roll isn't allowed on a "
                f"'{node_type}' (only template_grid)"
            )
        _validate_roll("text", node["label_roll"], path=f"{path}.label_roll")

    if "live" in node:
        _validate_live(node_type, node, path=f"{path}.live")

    for key in _CHILD_ELEMENT_KEYS:
        if key not in node:
            continue
        children = node[key]
        if not isinstance(children, list):
            raise ValidationError(f"Sheet element at {path}.{key} must be an array")
        for index, child in enumerate(children):
            _validate_node(
                child,
                path=f"{path}.{key}[{index}]",
                depth=depth + 1,
            )


def _validate_grid_keys(node_type: str, node: dict, *, path: str) -> None:
    if "row" in node:
        raise ValidationError(
            f"'row' at {path} is the old grid shape; a table of generated rows is "
            "a 'template_grid' with 'items' and a 'template', and a grid takes "
            "'content' ('grid_row's)"
        )
    if node_type == "grid":
        wrong, hint = _GRID_ONLY_KEYS, "use a 'template_grid' for 'items'"
    else:
        wrong, hint = _TEMPLATE_GRID_ONLY_KEYS, "use a 'grid' for 'content'"
    for key in wrong:
        if key in node:
            raise ValidationError(
                f"'{key}' at {path}.{key} isn't allowed on a '{node_type}'; {hint}"
            )
    if node_type == "grid":
        _validate_grid_row_keys(node, path=path)


def _validate_grid_row_keys(node: dict, *, path: str) -> None:
    content = node.get("content")
    if not isinstance(content, list):
        return
    seen: dict[str, int] = {}
    for index, child in enumerate(content):
        if not isinstance(child, dict) or child.get("type") != "grid_row":
            continue
        row_path = f"{path}.content[{index}]"
        key = child.get("key")
        if not isinstance(key, str) or not key.strip():
            raise ValidationError(
                f"Sheet grid_row at {row_path} needs a 'key' (a non-empty string)"
            )
        if key in seen:
            raise ValidationError(
                f"Sheet grid_row at {row_path}: key '{key}' is already used by "
                f"another row of this grid at {path}.content[{seen[key]}]"
            )
        seen[key] = index


_ORIENT_TYPES = frozenset({"section"})
_ORIENTS = ("horizontal", "vertical")


def _validate_orient(node_type: str, node: dict, *, path: str) -> None:
    if node_type not in _ORIENT_TYPES:
        raise ValidationError(
            f"'orient_children' at {path} isn't allowed on a '{node_type}' "
            "(only section)"
        )
    if node["orient_children"] not in _ORIENTS:
        raise ValidationError(
            f"Sheet 'orient_children' at {path} must be one of {', '.join(_ORIENTS)}"
        )


# A single non-negative px, rem, or em length; `0` needs no unit.
_SECTION_WIDTH_RE = re.compile(r"(\d+(\.\d+)?(px|rem|em)|0)")


def _validate_section_sizing(node: dict, *, path: str) -> None:
    if "width" in node:
        width = node["width"]
        if not isinstance(width, str) or not _SECTION_WIDTH_RE.fullmatch(width.strip()):
            raise ValidationError(
                f"Sheet 'width' at {path}.width must be a non-negative "
                "px, rem, or em length"
            )
    if "grow" in node:
        grow = node["grow"]
        if (
            isinstance(grow, bool)
            or not isinstance(grow, (int, float))
            or not math.isfinite(grow)
            or grow < 0
        ):
            raise ValidationError(
                f"Sheet 'grow' at {path}.grow must be a non-negative number"
            )


_SIZES = ("xs", "sm", "md", "lg", "full")
_SIZED_TYPES = frozenset({"input", "select", "text"})


def _validate_size(node_type: str, node: dict, *, path: str) -> None:
    if node_type not in _SIZED_TYPES:
        raise ValidationError(
            f"'size' at {path} isn't allowed on a '{node_type}' "
            "(only input, select, and computed text)"
        )
    if node_type == "text" and "formula" not in node:
        raise ValidationError(f"'size' at {path} is only allowed on a computed text")
    if node["size"] not in _SIZES:
        raise ValidationError(
            f"Sheet 'size' at {path} must be one of {', '.join(_SIZES)}"
        )


def _validate_live(node_type: str, node: dict, *, path: str) -> None:
    if node_type not in SCALAR_FIELD_TYPES:
        raise ValidationError(
            f"'live' at {path} isn't allowed on a '{node_type}' "
            "(only input, textarea, select and checkbox)"
        )
    if not isinstance(node["live"], bool):
        raise ValidationError(f"Sheet 'live' at {path} must be a boolean")
    if node["live"] and node_type == "textarea" and node.get("richtext") is True:
        raise ValidationError(f"'live' at {path} isn't allowed on a richtext textarea")


# Element types that may carry a `roll` (a group makes its whole row clickable).
_ROLLABLE_TYPES = frozenset({"text", "label", "group"})

_ROLL_KEYS = frozenset({"dice", "reason", "advantage", "mode", "icon"})
_ROLL_MODES = frozenset({"new", "add"})
_ICON_AXES = frozenset({"start", "middle", "end"})
_ICON_DEFAULT_X = "start"
_ICON_DEFAULT_Y = "middle"

# Literal text in a `roll.dice` template (outside `${...}`): the dice grammar's
# alphabet (digits, `d`, keep `h`/`l`, signs, the comma group separator) plus
# spaces.
_DICE_TEXT_RE = re.compile(r"[0-9dDhHlL+,\- ]*")


def _validate_roll(node_type: str, roll: object, *, path: str) -> None:
    if node_type not in _ROLLABLE_TYPES:
        raise ValidationError(
            f"'roll' at {path} isn't allowed on a '{node_type}' "
            "(only text, label and group)"
        )
    if not isinstance(roll, dict):
        raise ValidationError(f"Sheet 'roll' at {path} must be an object")

    unknown = sorted(set(roll) - _ROLL_KEYS)
    if unknown:
        raise ValidationError(f"Sheet 'roll' at {path} has unknown key '{unknown[0]}'")

    dice = roll.get("dice")
    if not isinstance(dice, str):
        raise ValidationError(f"Sheet 'roll.dice' at {path} must be a string")

    advantage = roll.get("advantage", False)
    if not isinstance(advantage, bool):
        raise ValidationError(f"Sheet 'roll.advantage' at {path} must be a boolean")
    _validate_dice_template(dice, path=path, advantage=advantage)

    if "reason" in roll:
        reason = roll["reason"]
        if not isinstance(reason, str):
            raise ValidationError(f"Sheet 'roll.reason' at {path} must be a string")
        try:
            parse_template(reason)
        except TemplateSyntaxError as err:
            raise ValidationError(f"Sheet 'roll.reason' at {path} {err}") from None

    mode = roll.get("mode", "new")
    if not isinstance(mode, str) or mode not in _ROLL_MODES:
        raise ValidationError(f"Sheet 'roll.mode' at {path} must be 'new' or 'add'")

    if "icon" in roll:
        _validate_roll_icon(roll["icon"], path=f"{path}.icon")


def _validate_roll_icon(icon: object, *, path: str) -> None:
    if not isinstance(icon, dict):
        raise ValidationError(f"Sheet 'roll.icon' at {path} must be an object")
    unknown = sorted(set(icon) - {"x", "y"})
    if unknown:
        raise ValidationError(
            f"Sheet 'roll.icon' at {path} has unknown key '{unknown[0]}'"
        )
    for axis in ("x", "y"):
        value = icon.get(axis, "start")
        if not isinstance(value, str) or value not in _ICON_AXES:
            raise ValidationError(
                f"Sheet 'roll.icon.{axis}' at {path} must be start, middle or end"
            )
    x = icon.get("x", _ICON_DEFAULT_X)
    y = icon.get("y", _ICON_DEFAULT_Y)
    if x == "middle" and y == "middle":
        raise ValidationError(
            f"Sheet 'roll.icon' at {path} can't be middle/middle (it would cover the text)"
        )


def _validate_dice_template(dice: str, *, path: str, advantage: bool) -> None:
    """Static check of a `roll.dice` template: parseable, literal text limited to
    the dice alphabet, and -- with every `${ref}` standing in as 2 -- the
    tidied result is a string the basic roller accepts (and, for advantage,
    holds a single d20). Whether the real values keep it valid is the
    frontend's runtime check."""
    try:
        parts = parse_template(dice)
    except TemplateSyntaxError as err:
        raise ValidationError(f"Sheet 'roll.dice' at {path} {err}") from None

    placeholder = ""
    for kind, value in parts:
        if kind == "text" and not _DICE_TEXT_RE.fullmatch(value):
            raise ValidationError(
                f"Sheet 'roll.dice' at {path} may only contain digits, spaces and "
                "the characters d, h, l, +, - and , outside ${...}"
            )
        placeholder += value if kind == "text" else "2"

    shape_error = _dice_shape_error(normalize_dice(placeholder))
    if shape_error:
        raise ValidationError(f"Sheet 'roll.dice' at {path} {shape_error}")

    if advantage and not has_single_d20(normalize_dice(placeholder)):
        raise ValidationError(
            f"Sheet 'roll.advantage' at {path} needs a single d20 term in 'dice'"
        )


def _dice_shape_error(dice: str) -> str | None:
    """Why the (tidied, space-free) `dice` isn't basic-roller grammar, or None."""
    saw_term = False
    total_dice = 0
    for group in dice.split(","):
        pos = 0
        for match in TERM_RE.finditer(group):
            if match.start() != pos:
                break
            pos = match.end()
            saw_term = True
            if match.group("sides") is not None:
                count = int(match.group("count") or 1)
                sides = int(match.group("sides"))
                if not 1 <= count <= MAX_DICE:
                    return f"rolls {count} dice; use 1 to {MAX_DICE}"
                if not 2 <= sides <= MAX_SIDES:
                    return f"has a d{sides}; dice need 2 to {MAX_SIDES} sides"
                total_dice += count
                if match.group("keep_count") is not None:
                    keep_count = int(match.group("keep_count"))
                    if not 1 <= keep_count <= count:
                        return f"keeps {keep_count} of {count} dice; keep 1 to {count}"
        if pos != len(group):
            return f"isn't a valid dice expression ('{dice}')"
    if total_dice > MAX_DICE:
        return f"rolls {total_dice} dice in total; the limit is {MAX_DICE}"
    return None if saw_term else "has no dice"


# Fields every published sheet must carry: name -> required element type.
REQUIRED_FIELDS = {"name": "input", "notes": "textarea"}

# Containers whose children write into the parent value scope, so a field
# inside one is still a single root-level value. ``loop`` is transparent too but
# can render its content many times, so a required field can't live in one.
_ROOT_SCOPE_CONTAINERS = frozenset({"section", "group", "list", "collapsible"})


def validate_publishable_layout(layout: object) -> None:
    """Shape check plus the fields every published sheet must have.

    Drafts only need :func:`validate_sheet_layout`; this is the stricter gate
    for publishing. Each required field must appear exactly once in the root
    value scope (repeater and grid content is per-row, so it doesn't count).
    """

    validate_sheet_layout(layout)

    found: dict[str, list[str]] = {name: [] for name in REQUIRED_FIELDS}
    _collect_root_fields(layout["elements"], found, path="elements")  # type: ignore[index]

    for name, element_type in REQUIRED_FIELDS.items():
        paths = found[name]
        if not paths:
            raise ValidationError(
                f"Sheet must have a top-level '{element_type}' named '{name}'"
            )
        if len(paths) > 1:
            raise ValidationError(
                f"Sheet has more than one '{name}' field ({', '.join(paths)})"
            )


def _collect_root_fields(
    nodes: list, found: dict[str, list[str]], *, path: str
) -> None:
    for index, node in enumerate(nodes):
        node_path = f"{path}[{index}]"
        node_type = node["type"]
        name = node.get("name")

        if name in REQUIRED_FIELDS:
            if node_type != REQUIRED_FIELDS[name]:
                raise ValidationError(
                    f"'{name}' at {node_path} must be a '{REQUIRED_FIELDS[name]}', "
                    f"not '{node_type}'"
                )
            found[name].append(node_path)

        if node_type in _ROOT_SCOPE_CONTAINERS:
            _collect_root_fields(
                node.get("content", []), found, path=f"{node_path}.content"
            )
