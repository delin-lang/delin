"""Parse, format and convert Delin documents."""

from typing import Any, BinaryIO, TextIO

from ._json import from_json, to_json
from ._model import MAX_DEPTH, DelinDecodeError, Document
from ._parser import Parser
from ._render import dumps, render

__all__ = [
    "MAX_DEPTH",
    "DelinDecodeError",
    "Document",
    "dump",
    "dumps",
    "format_json",
    "format_str",
    "from_json",
    "load",
    "loads",
    "parse_document",
    "to_json",
]


def parse_document(s: str) -> Document:
    """Parse Delin and retain comments, blank lines, paths and string styles."""
    return Parser(s).parse()


def loads(s: str) -> Any:
    """Decode Delin into Python values with ordered dictionaries for objects."""
    return parse_document(s).value


def load(fp: BinaryIO | TextIO) -> Any:
    """Read a Delin document from a text or UTF-8 binary stream."""
    source = fp.read()
    return loads(source.decode("utf-8") if isinstance(source, bytes) else source)


def dump(obj: Any, fp: TextIO) -> None:
    """Write canonical Delin to a text stream."""
    fp.write(dumps(obj))


def format_str(s: str) -> str:
    """Format Delin while preserving comments and folded paths."""
    return render(parse_document(s))


def format_json(s: str) -> str:
    """Convert strict JSON text to canonical Delin."""
    return dumps(from_json(s))
