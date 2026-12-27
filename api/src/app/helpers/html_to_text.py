"""Plain-text alternative for the HTML emails.

Elements marked ``data-text="omit"`` only make sense in HTML and are left out.
Images are left out too, unless marked ``data-text="alt"`` to print their alt text.
"""

import re
from dataclasses import dataclass
from html.parser import HTMLParser

_SKIPPED_TAGS = {"head", "script", "style", "title"}
_BLOCK_TAGS = {
    "blockquote",
    "body",
    "div",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "li",
    "ol",
    "p",
    "table",
    "td",
    "th",
    "tr",
    "ul",
}
# These have no end tag, so skipping one would swallow the rest of the document
_VOID_TAGS = {"br", "hr", "img", "input", "link", "meta"}
_WHITESPACE = re.compile(r"\s+")


@dataclass
class _Link:
    url: str
    label: str = ""


_Block = list[str | _Link]


class _BlockParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.blocks: list[_Block] = [[]]
        self._link: _Link | None = None
        self._skipped_tag: str | None = None
        self._skip_depth = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if self._skipped_tag:
            if tag == self._skipped_tag:
                self._skip_depth += 1
        elif tag in _SKIPPED_TAGS or (
            ("data-text", "omit") in attrs and tag not in _VOID_TAGS
        ):
            self._skipped_tag = tag
            self._skip_depth = 1
        elif tag == "a":
            self._link = _Link(url=dict(attrs).get("href") or "")
        elif tag == "br":
            self.blocks[-1].append("\n")
        elif tag == "img" and ("data-text", "alt") in attrs:
            # Not part of the surrounding link's label, so no URL follows it
            self.blocks[-1].append(dict(attrs).get("alt") or "")
        elif tag in _BLOCK_TAGS:
            self.blocks.append([])

    def handle_endtag(self, tag: str) -> None:
        if self._skipped_tag:
            if tag == self._skipped_tag:
                self._skip_depth -= 1
                if not self._skip_depth:
                    self._skipped_tag = None
        elif tag == "a" and self._link:
            self._link.label = _WHITESPACE.sub(" ", self._link.label).strip()
            # A link around nothing but an image has no text to stand for it
            if self._link.label:
                self.blocks[-1].append(self._link)
            self._link = None
        elif tag in _BLOCK_TAGS:
            self.blocks.append([])

    def handle_data(self, data: str) -> None:
        if self._skipped_tag:
            return
        text = _WHITESPACE.sub(" ", data)
        if self._link:
            self._link.label += text
        else:
            self.blocks[-1].append(text)


def _sole_link(block: _Block) -> _Link | None:
    """The link of a block that holds nothing else, such as a button."""
    content = [part for part in block if not isinstance(part, str) or part.strip()]
    if len(content) == 1 and isinstance(content[0], _Link):
        return content[0]
    return None


def _render_link(link: _Link, sole: bool, sole_urls: set[str]) -> str:
    if not link.url:
        return link.label
    if link.label == link.url:
        return link.url
    if sole:
        return f"{link.label}: {link.url}"
    # The URL gets its own line further down, so keep the sentence clean
    if link.url in sole_urls:
        return link.label
    return f"{link.label} ({link.url})"


def html_to_text(html: str) -> str:
    parser = _BlockParser()
    parser.feed(html)
    parser.close()

    sole_links = [_sole_link(block) for block in parser.blocks]
    sole_urls = {link.url for link in sole_links if link}

    paragraphs = []
    for block, sole in zip(parser.blocks, sole_links):
        text = "".join(
            part
            if isinstance(part, str)
            else _render_link(part, part is sole, sole_urls)
            for part in block
        )
        lines = (" ".join(line.split()) for line in text.split("\n"))
        if paragraph := "\n".join(lines).strip("\n"):
            paragraphs.append(paragraph)
    return "\n\n".join(paragraphs)
