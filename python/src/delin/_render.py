"""Canonical Delin layout for parsed documents and Python values."""

from typing import Any

from ._json import quote, scalar
from ._model import (
    BARE_KEY,
    DEPTH_ERROR,
    MAX_DEPTH,
    Comment,
    Document,
    Item,
    KeyPath,
    Node,
    StringStyle,
    Trivia,
)

MAX_INLINE_WIDTH = 80


def _from_value(value: Any, depth: int) -> Node:
    node = Node(value)
    if isinstance(value, (list, dict)) and depth >= MAX_DEPTH:
        raise ValueError(DEPTH_ERROR)
    if isinstance(value, dict):
        for key, child in value.items():
            if not isinstance(key, str):
                raise TypeError("object keys must be strings")
            node.items.append(Item(_from_value(child, depth + 1), (key,)))
    elif isinstance(value, list):
        node.items = [Item(_from_value(child, depth + 1)) for child in value]
    return node


def dumps(obj: Any) -> str:
    """Render Python data as Delin, omitting braces for nonempty root objects."""
    return render(Document(_from_value(obj, 0), isinstance(obj, dict) and bool(obj)))


def _path(path: KeyPath) -> str:
    return ".".join(key if BARE_KEY.fullmatch(key) else quote(key) for key in path)


def _is_block(node: Node, comment: Comment | None = None) -> bool:
    text = node.value
    return (
        comment is None
        and isinstance(text, str)
        and (node.style is StringStyle.BLOCK or "\n" in text)
        and all(c in "\n\t" or (c >= " " and c != "\x7f") for c in text)
    )


def _leaf(node: Node) -> str | None:
    if node.items or node.trailing_trivia:
        return None
    if isinstance(node.value, dict):
        return "{}"
    if isinstance(node.value, list):
        return "[]"
    return scalar(node.value)


def _has_trivia(node: Node) -> bool:
    return bool(node.trailing_trivia) or any(
        item.leading_trivia or item.post_colon_trivia or item.trailing_comment
        for item in node.items
    )


def _inline(node: Node, prefix: int, allow_nested: bool = True) -> str | None:
    if _has_trivia(node):
        return None
    obj = isinstance(node.value, dict)
    parts = []
    for item in node.items:
        child = item.value
        if _is_block(child):
            return None
        text = _leaf(child)
        if text is None:
            if not obj or (isinstance(child.value, dict) and not allow_nested):
                return None
            text = _inline(child, 0, False)
            if text is None:
                return None
        parts.append(f"{_path(item.path)}: {text}" if obj else text)
    body = ", ".join(parts)
    line = "{ " + body + " }" if obj else "[" + body + "]"
    return line if prefix + len(line) <= MAX_INLINE_WIDTH else None


def _comment(comment: Comment | None) -> str:
    return " #" + comment.text.replace("\r", " ") if comment else ""


def _trivia(out: list[str], trivia: Trivia, indent: str) -> None:
    blank = False
    for item in trivia:
        if item is not None:
            out.append(indent + "#" + item.text.replace("\r", " ") + "\n")
        elif not blank:
            out.append("\n")
        blank = item is None


def _block(out: list[str], text: str, indent: str) -> None:
    text.encode("utf-8")
    prefix = indent + "\\\\"
    out.append(prefix + text.replace("\n", "\n" + prefix))


def _entries(out: list[str], node: Node, indent: str) -> None:
    for item in node.items:
        _trivia(out, item.leading_trivia, indent)
        key = indent + _path(item.path) + ":"
        out.append(key)
        trivia = item.post_colon_trivia
        block = _is_block(item.value, item.trailing_comment)
        if trivia or block:
            if trivia and trivia[0] is not None:
                out.append(_comment(trivia[0]))
                trivia = trivia[1:]
            out.append("\n")
            inner = indent + "  "
            _trivia(out, trivia, inner)
            if block:
                _block(out, item.value.value, inner)
            else:
                out.append(inner)
                _node(out, item.value, inner, len(inner))
        else:
            out.append(" ")
            _node(out, item.value, indent, len(key) + 1)
        out.append(_comment(item.trailing_comment) + "\n")
    _trivia(out, node.trailing_trivia, indent)


def _node(out: list[str], node: Node, indent: str, prefix: int) -> None:
    line = _leaf(node) or _inline(node, prefix)
    if line is not None:
        out.append(line)
    elif isinstance(node.value, dict):
        out.append("{\n")
        _entries(out, node, indent + "  ")
        out.append(indent + "}")
    else:
        _array(out, node, indent)


def _array(out: list[str], node: Node, indent: str) -> None:
    inner = indent + "  "
    # Test each object at the column it would occupy in an expanded array.
    hug = not _has_trivia(node) and all(
        isinstance(item.value.value, dict)
        and item.value.items
        and _inline(item.value, len(inner)) is None
        for item in node.items
    )
    if hug:
        out.append("[")
        for index, item in enumerate(node.items):
            if index:
                out.append(", ")
            out.append("{\n")
            _entries(out, item.value, inner)
            out.append(indent + "}")
        out.append("]")
        return

    out.append("[\n")
    for index, item in enumerate(node.items):
        _trivia(out, item.leading_trivia, inner)
        if _is_block(item.value, item.trailing_comment):
            _block(out, item.value.value, inner)
            if index + 1 < len(node.items):
                out.append("\n" + inner + ",")
        else:
            out.append(inner)
            _node(out, item.value, inner, len(inner))
            out.append("," + _comment(item.trailing_comment))
        out.append("\n")
    _trivia(out, node.trailing_trivia, inner)
    out.append(indent + "]")


def render(doc: Document) -> str:
    out: list[str] = []
    if doc.implicit_root:
        if not doc.root.items and not any(doc.trailing_trivia):
            return ""
        _entries(out, doc.root, "")
    else:
        _trivia(out, doc.leading_trivia, "")
        if _is_block(doc.root, doc.trailing_comment):
            _block(out, doc.value, "")
        else:
            _node(out, doc.root, "", 0)
            out.append(_comment(doc.trailing_comment))
        out.append("\n")
    _trivia(out, doc.trailing_trivia, "")
    return "".join(out)
