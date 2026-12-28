"""Semantic values, source layout and diagnostics."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from enum import Enum
from typing import Any

MAX_DEPTH = 128
MIN_INT = -(1 << 127)
MAX_INT = (1 << 127) - 1
DEPTH_ERROR = f"maximum nesting depth of {MAX_DEPTH} exceeded"
BARE_KEY = re.compile(r"[A-Za-z_$][A-Za-z0-9_$-]*")
LINE_BREAK = re.compile(r"\r\n?|\n")


def _snippet(source: str, start: int, end: int) -> tuple[int, int, str]:
    line = 1 + source.count("\n", 0, start) + source.count("\r", 0, start)
    line -= source.count("\r\n", 0, start)
    left = max(source.rfind("\n", 0, start), source.rfind("\r", 0, start)) + 1
    col = start - left + 1
    newline = LINE_BREAK.search(source, start)
    right = newline.start() if newline else len(source)
    pad = "".join("\t" if c == "\t" else " " for c in source[left:start])
    carets = "^" * max(1, min(end, right) - start)
    snippet = (
        f" at {line}:{col}\n{line} | {source[left:right]}\n{' ' * len(str(line))} | {pad}{carets}"
    )
    return line, col, snippet


class DelinDecodeError(ValueError):
    """A parse failure with a character offset and one-based line and column."""

    def __init__(
        self,
        msg: str,
        source: str,
        pos: int,
        kind: str,
        end: int | None = None,
        previous: tuple[int, int] | None = None,
    ) -> None:
        self.msg = msg
        self.kind = kind
        self.pos = pos
        self.lineno, self.colno, location = _snippet(source, pos, end or pos + 1)
        if previous is not None:
            location += "\nnote: previous definition here" + _snippet(source, *previous)[2]
        super().__init__(msg + location)

    def __reduce__(self) -> tuple:
        # Restore the rendered diagnostic without retaining the source document.
        return ValueError.__new__, (type(self), *self.args), self.__dict__


class StringStyle(Enum):
    QUOTED = "quoted"
    BLOCK = "block"


@dataclass(slots=True)
class Comment:
    text: str
    line: int


# None denotes an intentional blank line.
Trivia = list[Comment | None]
KeyPath = tuple[str, ...]


@dataclass(slots=True)
class Item:
    """A member or array element. Only members have a key path."""

    value: Node
    path: KeyPath = ()
    leading_trivia: Trivia = field(default_factory=list)
    post_colon_trivia: Trivia = field(default_factory=list)
    trailing_comment: Comment | None = None


@dataclass(slots=True)
class Node:
    value: Any
    style: StringStyle = StringStyle.QUOTED
    items: list[Item] = field(default_factory=list)
    trailing_trivia: Trivia = field(default_factory=list)


@dataclass(slots=True)
class Document:
    """Parsed Delin with source layout. Use str(document) for canonical text."""

    root: Node
    implicit_root: bool
    leading_trivia: Trivia = field(default_factory=list)
    trailing_comment: Comment | None = None
    trailing_trivia: Trivia = field(default_factory=list)

    @property
    def value(self) -> Any:
        """The folded Python value in source order."""
        return self.root.value

    def __str__(self) -> str:
        from ._render import render

        return render(self)
