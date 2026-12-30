"""Decode and encode Delin data."""

from typing import Any, BinaryIO, TextIO

from ._json import from_json, to_json
from ._model import MAX_DEPTH, DelinDecodeError
from ._parser import Parser
from ._render import dumps

__all__ = [
    "MAX_DEPTH",
    "DelinDecodeError",
    "dump",
    "dumps",
    "from_json",
    "load",
    "loads",
    "to_json",
]


def loads(s: str) -> Any:
    """Decode Delin into Python values with ordered dictionaries for objects."""
    return Parser(s).parse()


def load(fp: BinaryIO | TextIO) -> Any:
    """Read a Delin document from a text or UTF-8 binary stream."""
    source = fp.read()
    return loads(source.decode("utf-8") if isinstance(source, bytes) else source)


def dump(obj: Any, fp: TextIO, *, compact: bool = False) -> None:
    """Write canonical Delin to a text stream."""
    fp.write(dumps(obj, compact=compact))
