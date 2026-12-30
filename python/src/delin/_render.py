"""Canonical Delin layout for Python values."""

from typing import Any

from ._json import quote, scalar
from ._model import BARE_KEY, DEPTH_ERROR, MAX_DEPTH

MAX_INLINE_WIDTH = 80


def _key(key: Any) -> str:
    return str.__str__(key) if isinstance(key, str) and BARE_KEY.fullmatch(key) else quote(key)


def _is_block(text: Any) -> bool:
    return (
        isinstance(text, str)
        and "\n" in text
        and all(c in "\n\t" or (c >= " " and c != "\x7f") for c in text)
    )


def _inline(value: Any, depth: int, prefix: int, allow_nested: bool = True) -> str | None:
    if not isinstance(value, (dict, list)):
        return None if _is_block(value) else scalar(value)
    if depth >= MAX_DEPTH:
        raise ValueError(DEPTH_ERROR)
    obj = isinstance(value, dict)
    if not value:
        return "{}" if obj else "[]"

    parts = []
    entries = value.items() if obj else enumerate(value)
    for key, child in entries:
        if (
            isinstance(child, (dict, list))
            and child
            and (not obj or (isinstance(child, dict) and not allow_nested))
        ):
            return None
        text = _inline(child, depth + 1, 0, False)
        if text is None:
            return None
        parts.append(_key(key) + ": " + text if obj else text)
    body = ", ".join(parts)
    line = "{ " + body + " }" if obj else "[" + body + "]"
    return line if prefix + len(line) <= MAX_INLINE_WIDTH else None


def _block(out: list[str], text: str, indent: str) -> None:
    text.encode("utf-8")
    prefix = indent + "\\\\"
    out.append(prefix + text.replace("\n", "\n" + prefix))


def _entries(out: list[str], obj: dict, depth: int, indent: str) -> None:
    for key, child in obj.items():
        label = indent + _key(key) + ":"
        out.append(label)
        if _is_block(child):
            out.append("\n")
            _block(out, child, indent + "  ")
        else:
            out.append(" ")
            _write(out, child, depth + 1, indent, len(label) + 1)
        out.append("\n")


def _write(out: list[str], value: Any, depth: int, indent: str, prefix: int) -> None:
    line = _inline(value, depth, prefix)
    if line is not None:
        out.append(line)
    elif isinstance(value, dict):
        out.append("{\n")
        _entries(out, value, depth, indent + "  ")
        out.append(indent + "}")
    elif isinstance(value, list):
        _array(out, value, depth, indent)
    else:
        _block(out, value, indent)


def _array(out: list[str], values: list, depth: int, indent: str) -> None:
    inner = indent + "  "
    # Test each object at the column it would occupy in an expanded array.
    if all(
        isinstance(child, dict) and child and _inline(child, depth + 1, len(inner)) is None
        for child in values
    ):
        out.append("[")
        for index, child in enumerate(values):
            if index:
                out.append(", ")
            out.append("{\n")
            _entries(out, child, depth + 1, inner)
            out.append(indent + "}")
        out.append("]")
        return

    out.append("[\n")
    for index, child in enumerate(values):
        if _is_block(child):
            _block(out, child, inner)
            if index + 1 < len(values):
                out.append("\n" + inner + ",")
        else:
            out.append(inner)
            _write(out, child, depth + 1, inner, len(inner))
            out.append(",")
        out.append("\n")
    out.append(indent + "]")


def _compact(value: Any, depth: int, after_key: bool = False) -> str:
    prefix = ":" if after_key else ""
    if not isinstance(value, (dict, list)):
        return prefix + scalar(value)
    if depth >= MAX_DEPTH:
        raise ValueError(DEPTH_ERROR)
    if isinstance(value, list):
        return prefix + "[" + ",".join(_compact(child, depth + 1) for child in value) + "]"

    body = ",".join(
        _key(key) + _compact(child, depth + 1, after_key=True)
        for key, child in value.items()
    )
    if after_key and len(value) == 1:
        return "." + body
    if depth == 0 and value:
        return body
    return prefix + "{" + body + "}"


def dumps(obj: Any, *, compact: bool = False) -> str:
    """Render Python data as Delin, omitting braces for nonempty root objects."""
    if compact:
        return _compact(obj, 0)
    out: list[str] = []
    if isinstance(obj, dict) and obj:
        _entries(out, obj, 0, "")
    else:
        _write(out, obj, 0, "", 0)
        out.append("\n")
    return "".join(out)
