"""Plain-text extraction from ProseMirror/TipTap document JSON."""

# Nodes whose content must not leak into a text excerpt: quotes repeat someone
# else's post, and a note is hidden from everyone but the users it names.
EXCLUDED_NODE_TYPES = frozenset({"quote", "blockquote", "note"})
SPOILER_NODE_TYPE = "spoiler"
QUOTE_NODE_TYPE = "quote"
OOC_VARIANT = "ooc"
SPOILER_PREVIEW_PLACEHOLDER = "[Spoiler]"


def _is_excluded(node: dict) -> bool:
    """Whether the node's content is left out of text and mentions. An OOC block is
    a quote node, but it's the author's own words, so it stays."""
    node_type = node.get("type")
    if node_type == QUOTE_NODE_TYPE:
        attrs = node.get("attrs")
        return not (isinstance(attrs, dict) and attrs.get("variant") == OOC_VARIANT)
    return node_type in EXCLUDED_NODE_TYPES


SPEAKER_NODE_TYPE = "npcSpeaker"
ROSTER_NODE_TYPE = "npcRoster"
MAX_ROSTER_TITLE_LENGTH = 100


def _roster_text(attrs: dict, npc_names: dict[int, str]) -> str:
    """``"Title: Name, Name"`` for a roster block's attrs (just the names when it
    has no title; unknown NPCs are left out)."""
    raw_ids = attrs.get("npcIds")
    names = [
        npc_names[npc_id]
        for npc_id in (raw_ids if isinstance(raw_ids, list) else [])
        if isinstance(npc_id, int) and npc_id in npc_names
    ]
    title = attrs.get("title")
    title = title.strip() if isinstance(title, str) else ""
    listed = ", ".join(names)
    if title and listed:
        return f"{title}: {listed}"
    return title or listed


MAP_NODE_TYPE = "map"


def _map_text(attrs: object) -> str:
    """The pin labels of a map, space-separated; its URL and coordinates aren't
    text anyone reads."""
    pins = attrs.get("pins") if isinstance(attrs, dict) else None
    labels = [
        pin["label"]
        for pin in (pins if isinstance(pins, list) else [])
        if isinstance(pin, dict) and isinstance(pin.get("label"), str)
    ]
    return " ".join(labels)


IMAGE_NODE_TYPES = frozenset({"image", "imageUpload"})
MENTION_NODE_TYPE = "mention"
# What an @mention reads as when its user is gone or unknown.
DELETED_MENTION_NAME = "[deleted]"


def _collect(
    node: dict,
    parts: list[str],
    npc_names: dict[int, str],
    image_placeholder: str | None = None,
    user_names: dict[int, str] | None = None,
    spoiler_placeholder: str | None = None,
) -> None:
    node_type = node.get("type")
    if _is_excluded(node):
        # Still a block boundary, so the text around it doesn't run together.
        parts.append(" ")
        return
    if node_type == SPOILER_NODE_TYPE and spoiler_placeholder is not None:
        parts.append(f" {spoiler_placeholder} ")
        return
    if node_type == "text":
        parts.append(node.get("text", ""))
        return
    if node_type == MENTION_NODE_TYPE:
        # Inline, so no trailing separator: "@bob, hi" must not become "@bob , hi".
        user_id = (node.get("attrs") or {}).get("userId")
        name = (user_names or {}).get(user_id) if isinstance(user_id, int) else None
        parts.append(f"@{name or DELETED_MENTION_NAME}")
        return
    if node_type in IMAGE_NODE_TYPES and image_placeholder is not None:
        parts.append(f" {image_placeholder} ")
        return
    if node_type == SPEAKER_NODE_TYPE:
        npc_id = (node.get("attrs") or {}).get("npcId")
        name = npc_names.get(npc_id) if isinstance(npc_id, int) else None
        if name:
            parts.append(f" {name}: ")
    if node_type == ROSTER_NODE_TYPE:
        parts.append(f" {_roster_text(node.get('attrs') or {}, npc_names)} ")
    if node_type == MAP_NODE_TYPE:
        parts.append(f" {_map_text(node.get('attrs'))} ")
    for child in node.get("content") or []:
        _collect(
            child, parts, npc_names, image_placeholder, user_names, spoiler_placeholder
        )
    # Block nodes, hard breaks and rules all separate the text around them.
    parts.append(" ")


def prose_to_text(
    body: dict,
    npc_names: dict[int, str] | None = None,
    image_placeholder: str | None = None,
    user_names: dict[int, str] | None = None,
    spoiler_placeholder: str | None = None,
) -> str:
    """The visible text of a document, with whitespace collapsed to single spaces.

    A quick NPC speaker block's text is kept, prefixed with ``"Name: "`` when its
    id is in ``npc_names`` (this function has no database access). A roster block
    becomes ``"Title: Name, Name"`` from the same names. Images contribute nothing
    unless ``image_placeholder`` is given, which then stands in for each one. An
    @mention becomes ``"@username"`` from ``user_names``, or ``"@[deleted]"`` when
    its id isn't in there. A spoiler block's text is kept unless
    ``spoiler_placeholder`` is given, which then stands in for the whole block.
    """
    parts: list[str] = []
    _collect(
        body, parts, npc_names or {}, image_placeholder, user_names, spoiler_placeholder
    )
    return " ".join("".join(parts).split())


def _walk(node: object):
    """Every dict node in the document, parents before children."""
    if not isinstance(node, dict):
        return
    yield node
    content = node.get("content")
    for child in content if isinstance(content, list) else []:
        yield from _walk(child)


def roster_attrs(body: dict) -> list[dict]:
    found = []
    for node in _walk(body):
        if node.get("type") == ROSTER_NODE_TYPE:
            attrs = node.get("attrs")
            found.append(attrs if isinstance(attrs, dict) else {})
    return found


def raw_content_npc_ids(body: dict) -> list:
    """The NPC ids named by the document's speaker blocks (``npcId``) and roster
    blocks (each of ``npcIds``), as stored (so possibly missing or not an int), in
    document order. A roster whose ``npcIds`` isn't a list contributes ``None``."""
    found: list = []
    for node in _walk(body):
        node_type = node.get("type")
        attrs = node.get("attrs")
        attrs = attrs if isinstance(attrs, dict) else {}
        if node_type == SPEAKER_NODE_TYPE:
            found.append(attrs.get("npcId"))
        elif node_type == ROSTER_NODE_TYPE:
            ids = attrs.get("npcIds")
            found.extend(ids if isinstance(ids, list) else [None])
    return found


MAX_ID = 2**31 - 1


def is_valid_id(value: object) -> bool:
    """Whether ``value`` could be a database id (a positive 32-bit int)."""
    return (
        isinstance(value, int) and not isinstance(value, bool) and 0 < value <= MAX_ID
    )


def content_npc_ids(body: dict) -> list[int]:
    """The distinct, well-formed quick NPC ids named by speaker and roster blocks
    anywhere in the document, in order of first appearance."""
    ids = [npc_id for npc_id in raw_content_npc_ids(body) if is_valid_id(npc_id)]
    return list(dict.fromkeys(ids))


def _walk_visible(node: object):
    """Like ``_walk``, but without descending into quotes and notes (and not
    yielding them either)."""
    if not isinstance(node, dict) or _is_excluded(node):
        return
    yield node
    content = node.get("content")
    for child in content if isinstance(content, list) else []:
        yield from _walk_visible(child)


def _mention_user_id(node: dict) -> object:
    attrs = node.get("attrs")
    return attrs.get("userId") if isinstance(attrs, dict) else None


def raw_mention_user_ids(body: dict) -> list:
    """The ``userId`` of every mention node in the document, quoted ones too, as
    stored (so possibly missing or not an int), in document order."""
    return [
        _mention_user_id(node)
        for node in _walk(body)
        if node.get("type") == MENTION_NODE_TYPE
    ]


def all_mention_user_ids(body: dict) -> list[int]:
    """The distinct, well-formed user ids of every mention node in the document,
    quoted ones too (they still render), in order of first appearance."""
    ids = [i for i in raw_mention_user_ids(body) if is_valid_id(i)]
    return list(dict.fromkeys(ids))


def mentioned_user_ids(body: dict) -> list[int]:
    """The distinct, well-formed ids of the users the document actually mentions,
    in order of first appearance. Mentions inside a quote (someone else's words),
    blockquote or note don't count."""
    ids = [
        user_id
        for node in _walk_visible(body)
        if node.get("type") == MENTION_NODE_TYPE
        and is_valid_id(user_id := _mention_user_id(node))
    ]
    return list(dict.fromkeys(ids))


NOTE_NODE_TYPE = "note"
NOTE_MODE_PRIVATE = "private"
# Most users one note may name.
MAX_NOTE_RECIPIENTS = 20


def _node_attrs(node: dict) -> dict:
    attrs = node.get("attrs")
    return attrs if isinstance(attrs, dict) else {}


def raw_note_recipient_ids(node: dict) -> list | None:
    """The ``userIds`` of a note node as stored (so possibly not an int each), or
    ``None`` when it isn't a list. A note without the attr has no recipients."""
    ids = _node_attrs(node).get("userIds", [])
    return ids if isinstance(ids, list) else None


def note_recipient_ids(node: dict) -> list[int]:
    """The distinct, well-formed recipient ids of a note node, in order."""
    ids = raw_note_recipient_ids(node) or []
    return list(dict.fromkeys(i for i in ids if is_valid_id(i)))


def is_hidden_note(node: dict) -> bool:
    return (
        node.get("type") == NOTE_NODE_TYPE and _node_attrs(node).get("hidden") is True
    )


def note_nodes(body: dict) -> list[dict]:
    """Every note node in the document, nested ones too, in document order."""
    return [node for node in _walk(body) if node.get("type") == NOTE_NODE_TYPE]


def all_note_recipient_ids(body: dict) -> list[int]:
    """The distinct, well-formed recipient ids across every note in the document."""
    ids = [i for node in note_nodes(body) for i in note_recipient_ids(node)]
    return list(dict.fromkeys(ids))


def redact_notes(body: dict, viewer_id: int | None, sees_all_notes: bool) -> dict:
    """A copy of the document with the notes the viewer can't read taken out.

    A viewer reads a note if ``sees_all_notes`` (the post's author, a GM of its
    game, or a moderator of its forum) or if they are one of its recipients. Any
    other note becomes a stub: its attrs (recipients, mode) with ``hidden`` set and
    a single empty paragraph for content, so none of its text is in the result. A
    private note is dropped instead, with no stub. The whole document is walked, so
    notes inside quotes, lists, or other notes are covered. The input isn't
    changed.
    """
    redacted = _redact_node(body, viewer_id, sees_all_notes)
    if redacted is None:
        # Only possible for a malformed document whose root is a private note.
        return {"type": "doc", "content": [{"type": "paragraph"}]}
    return redacted


def _redact_node(node: object, viewer_id: int | None, sees_all: bool):
    """The redacted copy of ``node``, or ``None`` when it is to be dropped."""
    if not isinstance(node, dict):
        return node
    if node.get("type") == NOTE_NODE_TYPE and not sees_all:
        attrs = _node_attrs(node)
        if viewer_id is None or viewer_id not in note_recipient_ids(node):
            if attrs.get("mode") == NOTE_MODE_PRIVATE:
                return None
            return {
                "type": NOTE_NODE_TYPE,
                "attrs": {
                    "mode": "note",
                    "userIds": note_recipient_ids(node),
                    "hidden": True,
                },
                "content": [{"type": "paragraph"}],
            }
    content = node.get("content")
    if not isinstance(content, list):
        return dict(node)
    redacted = []
    for child in content:
        new_child = _redact_node(child, viewer_id, sees_all)
        if new_child is not None:
            redacted.append(new_child)
    if content and not redacted:
        # Every child was a private note; a block container can't be left empty.
        redacted = [{"type": "paragraph"}]
    return {**node, "content": redacted}


def summarize(text: str, limit: int = 160) -> str:
    """``text`` with whitespace collapsed, cut to at most ``limit`` characters at a
    word boundary and ended with an ellipsis when it was cut."""
    text = " ".join(text.split())
    if len(text) <= limit:
        return text
    head = text[: limit - 1]
    if text[limit - 1].isspace():
        cut = head
    else:
        cut = head.rsplit(" ", 1)[0] if " " in head else head
    return cut.rstrip() + "…"


def prose_snippet(
    body: dict,
    limit: int,
    npc_names: dict[int, str] | None = None,
    image_placeholder: str | None = None,
    user_names: dict[int, str] | None = None,
) -> str:
    """``prose_to_text`` cut to at most ``limit`` characters, ending in an ellipsis
    when it was cut. A preview never shows spoiler text; it reads ``[Spoiler]``."""
    text = prose_to_text(
        body, npc_names, image_placeholder, user_names, SPOILER_PREVIEW_PLACEHOLDER
    )
    if len(text) <= limit:
        return text
    return text[: limit - 1].rstrip() + "…"
