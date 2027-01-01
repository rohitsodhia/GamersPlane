"""The types of the values in a template layout, checked on every save.

The builder and the renderer assume them (see `types.ts` and
TEMPLATE_AUTHORING.md), and the renderer can't show a block that breaks them.
Unknown keys are left alone, and ``null`` reads as an absent key.
"""

from __future__ import annotations

import math
from collections.abc import Callable

from app.exceptions import ValidationError

# Pydantic can't serialize a response much past 250 levels, and `copy.deepcopy`
# fails a few hundred levels in. The 64 nested elements that
# `layout_validation` allows take about 130, leaving the rest for formulas.
MAX_JSON_DEPTH = 200


def check_json(layout: dict) -> None:
    """Refuse JSON that can't be stored or sent back: nested too deeply, or
    holding ``NaN`` or an infinity. Iterative, so depth can't exhaust the stack."""
    # A path is a (parent path, part) chain, joined only for an error.
    stack: list[tuple[object, int, tuple | None]] = [(layout, 1, None)]
    while stack:
        value, depth, path = stack.pop()
        if isinstance(value, float) and not math.isfinite(value):
            raise ValidationError(
                f"Template layout has a number that isn't finite at {_joined(path)}"
            )
        if isinstance(value, dict):
            children = [(f".{key}", child) for key, child in value.items()]
        elif isinstance(value, list):
            children = [(f"[{index}]", child) for index, child in enumerate(value)]
        else:
            continue
        if depth > MAX_JSON_DEPTH:
            raise ValidationError(
                f"Template layout nests too deeply at {_joined(path)[:100]}..."
            )
        stack.extend(
            (child, depth + 1, (path, part)) for part, child in reversed(children)
        )


def _joined(path: tuple | None) -> str:
    parts: list[str] = []
    while path is not None:
        path, part = path
        parts.append(part)
    return "".join(reversed(parts)).removeprefix(".")


type _Check = Callable[[object, str], None]


def _fail(path: str, expected: str) -> None:
    key = path.rsplit(".", 1)[-1]
    raise ValidationError(f"Template '{key}' at {path} must be {expected}")


def _is_number(value: object) -> bool:
    return isinstance(value, int | float) and not isinstance(value, bool)


def _string(value: object, path: str) -> None:
    if not isinstance(value, str):
        _fail(path, "a string")


def _number(value: object, path: str) -> None:
    if not _is_number(value):
        _fail(path, "a number")


def _boolean(value: object, path: str) -> None:
    if not isinstance(value, bool):
        _fail(path, "a boolean")


def _object(value: object, path: str) -> None:
    if not isinstance(value, dict):
        _fail(path, "an object")


def check_style_bundle(value: object, path: str) -> None:
    if not isinstance(value, dict):
        raise ValidationError(f"Template styles at {path} must be an object")
    for prop, setting in value.items():
        if not (setting is None or isinstance(setting, str) or _is_number(setting)):
            raise ValidationError(
                f"Template style at {path}.{prop} must be a string or a number"
            )


def _style_when(value: object, path: str) -> None:
    if not isinstance(value, list):
        _fail(path, "a list of objects with 'when' and 'styles'")
    for index, rule in enumerate(value):
        rule_path = f"{path}[{index}]"
        if (
            not isinstance(rule, dict)
            or rule.get("when") is None
            or rule.get("styles") is None
        ):
            raise ValidationError(
                f"Template 'style_when' entry at {rule_path} must be an object "
                "with 'when' and 'styles'"
            )
        check_style_bundle(rule["styles"], f"{rule_path}.styles")


def _columns(value: object, path: str) -> None:
    if not isinstance(value, list) or not all(isinstance(t, str) for t in value):
        _fail(path, "a list of strings")


def _objects(value: object, path: str) -> None:
    if not isinstance(value, list):
        _fail(path, "a list of objects")
    for index, item in enumerate(value):
        if not isinstance(item, dict):
            raise ValidationError(
                f"Template item at {path}[{index}] must be a JSON object"
            )


def _grid_items(value: object, path: str) -> None:
    _objects(value, path)
    for index, item in enumerate(value):
        for key in ("id", "key", "label"):
            if item.get(key) is not None:
                _string(item[key], f"{path}[{index}].{key}")


def _select_values(value: object, path: str) -> None:
    expected = "a list of strings or {value, label} objects with string values"
    if not isinstance(value, list):
        _fail(path, expected)
    for index, option in enumerate(value):
        if isinstance(option, str):
            continue
        if not (
            isinstance(option, dict)
            and isinstance(option.get("value"), str)
            and isinstance(option.get("label"), str)
        ):
            raise ValidationError(
                f"Template option at {path}[{index}] must be a string or a "
                "{value, label} object with a string 'value' and 'label'"
            )


def _count(value: object, path: str) -> None:
    if not (_is_number(value) or isinstance(value, dict)):
        _fail(path, "a number or a formula")


def _on_click(value: object, path: str) -> None:
    if isinstance(value, dict):
        if "row" in value:
            if value["row"] in ("add", "remove"):
                return
        elif isinstance(value.get("set"), str) and value.get("to") is not None:
            return
    _fail(path, "{set, to} with a string 'set', or {row} of 'add' or 'remove'")


def _input_default(value: object, path: str) -> None:
    if not (isinstance(value, str) or _is_number(value)):
        _fail(path, "a string or a number")


def _textarea_default(value: object, path: str) -> None:
    # A rich text box may hold a document, and keeps it if rich text is turned off.
    if isinstance(value, dict) and value.get("type") == "doc":
        return
    if not (isinstance(value, str) or _is_number(value)):
        _fail(path, "a string, a number, or a rich text document")


_ANY_ELEMENT: dict[str, _Check] = {
    "id": _string,
    "name": _string,
    "key": _string,
    "class": _string,
    "styles": check_style_bundle,
    "class_when": _object,
    "style_when": _style_when,
    "col": _number,
    "attach_label": _boolean,
}

_TABLE: dict[str, _Check] = {"columns": _columns, "row_class": _string}

_BY_TYPE: dict[str, dict[str, _Check]] = {
    "label": {"text": _string},
    "header": {"text": _string, "headerbar": _boolean, "margin_content": _boolean},
    "text": {"text": _string},
    "input": {"default": _input_default, "maxlength": _number},
    "textarea": {
        "default": _textarea_default,
        "maxlength": _number,
        "rows": _number,
        "richtext": _boolean,
    },
    "select": {"values": _select_values, "default": _string},
    "checkbox": {"default": _boolean},
    "repeater": {
        **_TABLE,
        "min": _number,
        "max": _number,
        "add_label": _string,
        "add_class": _string,
    },
    "grid": _TABLE,
    "template_grid": {**_TABLE, "items": _grid_items},
    "loop": {"items": _objects, "count": _count},
    "button": {"label": _string, "on_click": _on_click},
    "collapsible": {"collapsed": _boolean},
    "collapsible-toggle": {"label": _string, "target": _string},
}


def check_node_shapes(node: dict, *, path: str) -> None:
    for checks in (_ANY_ELEMENT, _BY_TYPE.get(node["type"], {})):
        for key, check in checks.items():
            if node.get(key) is not None:
                check(node[key], f"{path}.{key}")
