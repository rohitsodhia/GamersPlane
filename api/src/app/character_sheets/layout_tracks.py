"""Grid track tokens -- mirrors the frontend's `style-allowlist.ts`.

A `column`'s `width` is one grid track, checked against the same closed
vocabulary the renderer applies to a `grid`'s `columns` entries. `repeat()` is
left out because it expands to several tracks, and a column is exactly one.
"""

from __future__ import annotations

import re

_NUMBER = r"-?\d+(\.\d+)?"
_LENGTH_RE = re.compile(rf"^({_NUMBER}(px|rem|em|%|ch|vh|vw|ex)|0)$")
_FR_RE = re.compile(r"^\d+(\.\d+)?fr$")
_CHAR_SHEET_VAR_RE = re.compile(r"^var\(--char-sheet-[a-z0-9-]+\)$", re.IGNORECASE)
_MINMAX_RE = re.compile(r"^minmax\((.*)\)$", re.IGNORECASE | re.DOTALL)
_TRACK_KEYWORDS = frozenset({"auto", "min-content", "max-content"})


def _is_size_token(token: str) -> bool:
    is_length = token == "0" or (
        _LENGTH_RE.fullmatch(token) is not None and not token.startswith("-")
    )
    return (
        is_length
        or _FR_RE.fullmatch(token) is not None
        or token in _TRACK_KEYWORDS
        or _CHAR_SHEET_VAR_RE.fullmatch(token) is not None
    )


def _split_top_level_commas(text: str) -> list[str]:
    parts: list[str] = []
    depth = 0
    current = ""
    for char in text:
        if char == "(":
            depth += 1
        elif char == ")":
            depth = max(0, depth - 1)
        if depth == 0 and char == ",":
            if current.strip():
                parts.append(current.strip())
            current = ""
        else:
            current += char
    if current.strip():
        parts.append(current.strip())
    return parts


def is_single_track_token(raw: object) -> bool:
    """A size token or a `minmax(<size>, <size>)`; no `calc()` or `repeat()`."""
    if not isinstance(raw, str):
        return False
    token = raw.strip()
    if _is_size_token(token):
        return True
    match = _MINMAX_RE.fullmatch(token)
    if match is None:
        return False
    args = _split_top_level_commas(match.group(1))
    return len(args) == 2 and all(_is_size_token(arg) for arg in args)
