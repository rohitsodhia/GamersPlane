"""Structural validation for template layout documents.

The frontend renderer is lenient by design: an unknown element ``type`` or a
malformed formula renders nothing (with a dev-console warning) rather than
breaking the template. That is fine at render time, but it means a PATCH could
quietly persist a layout that is broken for everyone who opens the template later.

This module runs a shape check on the write path: the top-level keys, that
every element node is an object carrying a known ``type`` with well-formed child
arrays, and that the values the renderer reads have the right types (see
`layout_shapes.py`). It does not check per-type required keys, formula trees, or
the style allowlist, so unfinished drafts can be saved.

Anything that fails raises :class:`app.exceptions.ValidationError` with a
pointer to the offending node.
"""

from __future__ import annotations

import math
import re

from app.autocomplete.terms import LIST_KEY_PATTERN
from app.exceptions import ValidationError
from app.sheet_templates.layout_scopes import SCALAR_FIELD_TYPES
from app.sheet_templates.layout_shapes import (
    check_json,
    check_node_shapes,
    check_style_bundle,
)
from app.sheet_templates.roll_template import (
    TemplateSyntaxError,
    has_single_d20,
    normalize_dice,
    parse_template,
)
from app.tools.dice.basic import UNKNOWN, BasicRoll

SCHEMA_VERSION = 1

# Every element ``type`` the renderer knows (TEMPLATE_AUTHORING.md sec. 11). Keep in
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
# limit. Real templates nest a handful of levels; 64 is far past anything sane.
_MAX_DEPTH = 64


def validate_template_layout(layout: object) -> None:
    """Raise ``ValidationError`` unless ``layout`` matches the template profile."""

    if not isinstance(layout, dict):
        raise ValidationError("Template layout must be a JSON object")

    check_json(layout)

    if layout.get("schema_version") != SCHEMA_VERSION:
        raise ValidationError(
            f"Template layout 'schema_version' must be {SCHEMA_VERSION}"
        )

    if "classes" in layout:
        if not isinstance(layout["classes"], dict):
            raise ValidationError("Template layout 'classes' must be a JSON object")
        for name, bundle in layout["classes"].items():
            check_style_bundle(bundle, f"classes.{name}")

    elements = layout.get("elements")
    if not isinstance(elements, list):
        raise ValidationError("Template layout 'elements' must be an array")

    for index, node in enumerate(elements):
        _validate_node(node, path=f"elements[{index}]", depth=1)


def _validate_node(node: object, *, path: str, depth: int) -> None:
    if depth > _MAX_DEPTH:
        raise ValidationError(f"Template layout nests too deeply at {path}")

    if not isinstance(node, dict):
        raise ValidationError(f"Template element at {path} must be a JSON object")

    node_type = node.get("type")
    if not isinstance(node_type, str) or not node_type:
        raise ValidationError(f"Template element at {path} is missing a 'type'")

    if node_type not in KNOWN_ELEMENT_TYPES:
        raise ValidationError(
            f"Template element at {path} has unknown type '{node_type}'"
        )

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

    if "value_type" in node:
        _validate_value_type(node_type, node, path=f"{path}.value_type")

    if "allow_negative" in node:
        _validate_allow_negative(node_type, node, path=f"{path}.allow_negative")

    if "autocomplete" in node:
        _validate_autocomplete(node_type, node, path=f"{path}.autocomplete")

    if node_type == "input" and "format" in node:
        _validate_input_format(node["format"], path=f"{path}.format")

    check_node_shapes(node, path=path)

    for key in _CHILD_ELEMENT_KEYS:
        if key not in node:
            continue
        children = node[key]
        if not isinstance(children, list):
            raise ValidationError(f"Template element at {path}.{key} must be an array")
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
                f"Template grid_row at {row_path} needs a 'key' (a non-empty string)"
            )
        if key in seen:
            raise ValidationError(
                f"Template grid_row at {row_path}: key '{key}' is already used by "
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
            f"Template 'orient_children' at {path} must be one of {', '.join(_ORIENTS)}"
        )


# A single non-negative px, rem, or em length; `0` needs no unit.
_SECTION_WIDTH_RE = re.compile(r"(\d+(\.\d+)?(px|rem|em)|0)")


def _validate_section_sizing(node: dict, *, path: str) -> None:
    if "width" in node:
        width = node["width"]
        if not isinstance(width, str) or not _SECTION_WIDTH_RE.fullmatch(width.strip()):
            raise ValidationError(
                f"Template 'width' at {path}.width must be a non-negative "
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
                f"Template 'grow' at {path}.grow must be a non-negative number"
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
            f"Template 'size' at {path} must be one of {', '.join(_SIZES)}"
        )


def _validate_live(node_type: str, node: dict, *, path: str) -> None:
    if node_type not in SCALAR_FIELD_TYPES:
        raise ValidationError(
            f"'live' at {path} isn't allowed on a '{node_type}' "
            "(only input, textarea, select and checkbox)"
        )
    if not isinstance(node["live"], bool):
        raise ValidationError(f"Template 'live' at {path} must be a boolean")
    if node["live"] and node_type == "textarea" and node.get("richtext") is True:
        raise ValidationError(f"'live' at {path} isn't allowed on a richtext textarea")


_VALUE_TYPES = ("text", "int")


def _validate_value_type(node_type: str, node: dict, *, path: str) -> None:
    if node_type != "input":
        raise ValidationError(
            f"'value_type' at {path} isn't allowed on a '{node_type}' (only input)"
        )
    if node["value_type"] not in _VALUE_TYPES:
        raise ValidationError(
            f"Template 'value_type' at {path} must be one of {', '.join(_VALUE_TYPES)}"
        )


_LIST_KEY_RE = re.compile(LIST_KEY_PATTERN)


def _validate_autocomplete(node_type: str, node: dict, *, path: str) -> None:
    if node_type != "input":
        raise ValidationError(
            f"'autocomplete' at {path} isn't allowed on a '{node_type}' (only input)"
        )
    key = node["autocomplete"]
    if not isinstance(key, str) or not _LIST_KEY_RE.fullmatch(key):
        raise ValidationError(
            f"Template 'autocomplete' at {path} must be a list key: up to 30 "
            "lowercase letters, digits, and underscores, starting with a letter"
        )
    if node.get("value_type") == "int":
        raise ValidationError(
            f"'autocomplete' at {path} isn't allowed on a whole number input"
        )


def autocomplete_uses(layout: dict) -> list[tuple[str, str]]:
    """The ``(path, list key)`` of every `autocomplete` in a layout that has
    passed :func:`validate_template_layout`."""
    uses: list[tuple[str, str]] = []

    def visit(nodes: list, path: str) -> None:
        for index, node in enumerate(nodes):
            node_path = f"{path}[{index}]"
            if "autocomplete" in node:
                uses.append((f"{node_path}.autocomplete", node["autocomplete"]))
            for child_key in _CHILD_ELEMENT_KEYS:
                if child_key in node:
                    visit(node[child_key], f"{node_path}.{child_key}")

    visit(layout["elements"], "elements")
    return uses


_INPUT_FORMATS = ("number", "signed")


def _validate_input_format(value: object, *, path: str) -> None:
    if value not in _INPUT_FORMATS:
        raise ValidationError(
            f"Template 'format' at {path} must be one of {', '.join(_INPUT_FORMATS)}"
        )


def _validate_allow_negative(node_type: str, node: dict, *, path: str) -> None:
    if node_type != "input":
        raise ValidationError(
            f"'allow_negative' at {path} isn't allowed on a '{node_type}' (only input)"
        )
    if not isinstance(node["allow_negative"], bool):
        raise ValidationError(f"Template 'allow_negative' at {path} must be a boolean")


# Element types that may carry a `roll` (a group makes its whole row clickable).
_ROLLABLE_TYPES = frozenset({"text", "label", "group"})

_ROLL_KEYS = frozenset({"dice", "reason", "advantage", "mode", "icon"})
_ROLL_MODES = frozenset({"new", "add"})
_ICON_AXES = frozenset({"start", "middle", "end"})
_ICON_DEFAULT_X = "start"
_ICON_DEFAULT_Y = "middle"

# Literal text in a `roll.dice` template (outside `${...}`): the dice grammar's
# alphabet (digits, the letters of `d`, `adv`, `dis`, `r`, `ro`, `k`/`h`/`l`
# keep and drop, and `%`, `!`, `<`, `>`, `=`, signs, the comma group separator)
# plus spaces.
_DICE_TEXT_RE = re.compile(r"[0-9dDaAvVsSiIrRoOkKhHlL%!<>=+,\- ]*")


def _validate_roll(node_type: str, roll: object, *, path: str) -> None:
    if node_type not in _ROLLABLE_TYPES:
        raise ValidationError(
            f"'roll' at {path} isn't allowed on a '{node_type}' "
            "(only text, label and group)"
        )
    if not isinstance(roll, dict):
        raise ValidationError(f"Template 'roll' at {path} must be an object")

    unknown = sorted(set(roll) - _ROLL_KEYS)
    if unknown:
        raise ValidationError(
            f"Template 'roll' at {path} has unknown key '{unknown[0]}'"
        )

    dice = roll.get("dice")
    if not isinstance(dice, str):
        raise ValidationError(f"Template 'roll.dice' at {path} must be a string")

    advantage = roll.get("advantage", False)
    if not isinstance(advantage, bool):
        raise ValidationError(f"Template 'roll.advantage' at {path} must be a boolean")
    _validate_dice_template(dice, path=path, advantage=advantage)

    if "reason" in roll:
        reason = roll["reason"]
        if not isinstance(reason, str):
            raise ValidationError(f"Template 'roll.reason' at {path} must be a string")
        try:
            parse_template(reason)
        except TemplateSyntaxError as err:
            raise ValidationError(f"Template 'roll.reason' at {path} {err}") from None

    mode = roll.get("mode", "new")
    if not isinstance(mode, str) or mode not in _ROLL_MODES:
        raise ValidationError(f"Template 'roll.mode' at {path} must be 'new' or 'add'")

    if "icon" in roll:
        _validate_roll_icon(roll["icon"], path=f"{path}.icon")


def _validate_roll_icon(icon: object, *, path: str) -> None:
    if not isinstance(icon, dict):
        raise ValidationError(f"Template 'roll.icon' at {path} must be an object")
    unknown = sorted(set(icon) - {"x", "y"})
    if unknown:
        raise ValidationError(
            f"Template 'roll.icon' at {path} has unknown key '{unknown[0]}'"
        )
    for axis in ("x", "y"):
        value = icon.get(axis, "start")
        if not isinstance(value, str) or value not in _ICON_AXES:
            raise ValidationError(
                f"Template 'roll.icon.{axis}' at {path} must be start, middle or end"
            )
    x = icon.get("x", _ICON_DEFAULT_X)
    y = icon.get("y", _ICON_DEFAULT_Y)
    if x == "middle" and y == "middle":
        raise ValidationError(
            f"Template 'roll.icon' at {path} can't be middle/middle (it would cover the text)"
        )


def _validate_dice_template(dice: str, *, path: str, advantage: bool) -> None:
    """Static check of a `roll.dice` template: parseable, literal text limited to
    the dice alphabet, and the tidied result is a string the basic roller accepts
    with every `${ref}` an unknown number (so a value-dependent rule such as a
    keep/drop count is left to the frontend's runtime check on the real values).
    For advantage the dice must also hold a single d20, with refs standing in as 2."""
    try:
        parts = parse_template(dice)
    except TemplateSyntaxError as err:
        raise ValidationError(f"Template 'roll.dice' at {path} {err}") from None

    unknown = ""
    sample = ""
    for kind, value in parts:
        if kind == "text" and not _DICE_TEXT_RE.fullmatch(value):
            raise ValidationError(
                f"Template 'roll.dice' at {path} may only contain digits, spaces and "
                "dice-syntax characters outside ${...}"
            )
        unknown += value if kind == "text" else UNKNOWN
        sample += value if kind == "text" else "2"

    shape_error = _dice_shape_error(normalize_dice(unknown))
    if shape_error:
        raise ValidationError(f"Template 'roll.dice' at {path} {shape_error}")

    if advantage and not has_single_d20(normalize_dice(sample)):
        raise ValidationError(
            f"Template 'roll.advantage' at {path} needs a single d20 term in 'dice'"
        )


def _dice_shape_error(dice: str) -> str | None:
    """Why the (tidied, space-free) `dice` isn't basic-roller grammar, or None."""
    try:
        BasicRoll().new_roll(dice, lenient=True)
    except ValueError as err:
        return f"isn't valid dice: {err}"
    return None


# Fields every published template must carry: name -> required element type.
REQUIRED_FIELDS = {"name": "input", "notes": "textarea"}

# Containers whose children write into the parent value scope, so a field
# inside one is still a single root-level value. ``loop`` is transparent too but
# can render its content many times, so a required field can't live in one.
_ROOT_SCOPE_CONTAINERS = frozenset({"section", "group", "list", "collapsible"})


# Formulas write bare names (`hp - 1`), so a name can't hold a hyphen or look like
# a number; a key is only ever a later path segment, so it may start with a digit.
_NAME_RE = re.compile(r"[A-Za-z][A-Za-z0-9_]*")
_KEY_RE = re.compile(r"[A-Za-z0-9_]+")
_RESERVED_NAMES = frozenset({"true", "false"})

_NAME_RULE = (
    "a name starts with a letter, uses only letters, numbers, and underscores, "
    "and isn't 'true' or 'false'"
)
_KEY_RULE = "a key uses only letters, numbers, and underscores"

# Element types whose value a character stores under their id. A computed `text`
# does too.
_NAMED_TYPES = SCALAR_FIELD_TYPES | {"repeater", "grid", "template_grid"}


def _validate_publishable_nodes(nodes: list, *, path: str) -> None:
    for index, node in enumerate(nodes):
        node_path = f"{path}[{index}]"
        node_type = node["type"]

        name = node.get("name")
        # Without one the renderer stores the value under a key no save accepts.
        if name is None and _holds_value(node):
            what = "computed text" if node_type == "text" else node_type
            raise ValidationError(
                f"Template {what} at {node_path} needs a 'name' (a non-empty string)"
            )
        if name is not None and (
            not _NAME_RE.fullmatch(name) or name in _RESERVED_NAMES
        ):
            raise ValidationError(
                f"Invalid name '{name}' at {node_path}.name: {_NAME_RULE}"
            )

        if node_type == "select" and node.get("values") is None:
            raise ValidationError(
                f"Template select at {node_path} needs 'values' (a list of options)"
            )

        if node_type == "grid_row":
            _validate_key(node.get("key"), path=f"{node_path}.key")

        if node_type == "template_grid":
            _validate_item_keys(node.get("items") or [], path=node_path)
        elif node_type == "loop":
            for item_index, item in enumerate(node.get("items") or []):
                for key in item:
                    _validate_key(key, path=f"{node_path}.items[{item_index}]")

        for child_key in _CHILD_ELEMENT_KEYS:
            if child_key in node:
                _validate_publishable_nodes(
                    node[child_key], path=f"{node_path}.{child_key}"
                )


def _validate_item_keys(items: list, *, path: str) -> None:
    """A template grid's rows store their values by item, so each needs its own key."""
    seen: dict[str, int] = {}
    for index, item in enumerate(items):
        item_path = f"{path}.items[{index}]"
        key = item.get("key")
        if key is None or not key.strip():
            raise ValidationError(
                f"Template template_grid item at {item_path} needs a 'key' "
                "(a non-empty string)"
            )
        _validate_key(key, path=f"{item_path}.key")
        if key in seen:
            raise ValidationError(
                f"Template template_grid item at {item_path}: key '{key}' is already "
                f"used by another item of this grid at {path}.items[{seen[key]}]"
            )
        seen[key] = index


def _validate_key(key: object, *, path: str) -> None:
    if key is not None and (not isinstance(key, str) or not _KEY_RE.fullmatch(key)):
        raise ValidationError(f"Invalid key '{key}' at {path}: {_KEY_RULE}")


def _validate_unique_names(nodes: list, *, path: str) -> None:
    """Refuse two value fields with one name in a value scope, since a ref could
    only ever reach the first. Scopes mirror ``layout_scopes.py``; a collapsible's
    name is a namespace of its own."""
    seen: dict[str, str] = {}

    def visit(nodes: list, path: str) -> None:
        for index, node in enumerate(nodes):
            node_path = f"{path}[{index}]"
            node_type = node["type"]

            name = node.get("name")
            if name is not None and _holds_value(node):
                if name in seen:
                    raise ValidationError(
                        f"Template field at {node_path}: name '{name}' is already "
                        f"used by another field in this scope at {seen[name]}"
                    )
                seen[name] = node_path

            content_path = f"{node_path}.content"
            if node_type == "repeater":
                visit(node.get("header", []), f"{node_path}.header")
                _validate_unique_names(node.get("content", []), path=content_path)
            elif node_type == "template_grid":
                visit(node.get("header", []), f"{node_path}.header")
                _validate_unique_names(
                    node.get("template", []), path=f"{node_path}.template"
                )
            elif node_type == "grid":
                for child_index, child in enumerate(node.get("content", [])):
                    child_path = f"{content_path}[{child_index}].content"
                    if child["type"] == "grid_header":
                        visit(child.get("content", []), child_path)
                    elif child["type"] == "grid_row":
                        _validate_unique_names(
                            child.get("content", []), path=child_path
                        )
            else:
                visit(node.get("content", []), content_path)

    visit(nodes, path)


def _holds_value(node: dict) -> bool:
    computed = node["type"] == "text" and node.get("formula") is not None
    return computed or node["type"] in _NAMED_TYPES


def validate_publishable_layout(layout: object) -> None:
    """Shape check, per-element publish rules (names, keys, and `select` values),
    the fields every published template must have, and unique names per scope.

    Drafts only need :func:`validate_template_layout`; this is the stricter gate
    for publishing. Each required field must appear exactly once in the root
    value scope (repeater and grid content is per-row, so it doesn't count).
    """

    validate_template_layout(layout)
    _validate_publishable_nodes(layout["elements"], path="elements")  # type: ignore[index]

    found: dict[str, list[str]] = {name: [] for name in REQUIRED_FIELDS}
    _collect_root_fields(layout["elements"], found, path="elements")  # type: ignore[index]

    for name, element_type in REQUIRED_FIELDS.items():
        paths = found[name]
        if not paths:
            raise ValidationError(
                f"Template must have a top-level '{element_type}' named '{name}'"
            )
        if len(paths) > 1:
            raise ValidationError(
                f"Template has more than one '{name}' field ({', '.join(paths)})"
            )

    _validate_unique_names(layout["elements"], path="elements")  # type: ignore[index]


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
