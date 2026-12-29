"""Single-pass Delin and strict JSON parser."""

from __future__ import annotations

import json
import math
import re
from dataclasses import dataclass
from typing import Any, NoReturn

from ._model import (
    BARE_KEY,
    DEPTH_ERROR,
    LINE_BREAK,
    MAX_DEPTH,
    MAX_INT,
    MIN_INT,
    Comment,
    DelinDecodeError,
    Document,
    Item,
    Node,
    StringStyle,
    Trivia,
)

_NUMBER = re.compile(r"-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?")
_NUMBER_TEXT = re.compile(r"[A-Za-z0-9_$.+-]+")
_STRING_SPECIAL = re.compile(r'["\\\x00-\x1f\ud800-\udfff]')
_COMMENT_END = re.compile(r"\r?\n|[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ud800-\udfff]")
_BLOCK_END = re.compile(r"[\x00-\x08\x0a-\x1f\x7f\ud800-\udfff]")
_CONTINUATION = re.compile(r"\r?\n[ \t\r]*\\\\")
_ESCAPES = {'"': '"', "\\": "\\", "/": "/", "b": "\b", "f": "\f", "n": "\n", "r": "\r", "t": "\t"}
_LITERALS = {"true": True, "false": False, "null": None}


@dataclass(slots=True)
class _Token:
    kind: str
    start: int
    end: int
    line: int
    value: Any = None


class _Lexer:
    def __init__(self, source: str, strict: bool) -> None:
        if not isinstance(source, str):
            raise TypeError("expected a string")
        self.source = source
        self.strict = strict
        self.pos = 0
        self.line = 1

    def _error(self, kind: str, msg: str, pos: int) -> NoReturn:
        raise DelinDecodeError(msg, self.source, pos, kind, self.pos)

    def _invalid_char(self) -> NoReturn:
        char = self.source[self.pos]
        if "\ud800" <= char <= "\udfff":
            self._error("UnexpectedChar", f"unexpected character {char!r}", self.pos)
        self._error("ControlChar", f"unescaped control character U+{ord(char):04X}", self.pos)

    def _line_text(self, end: re.Pattern[str]) -> str:
        start = self.pos
        match = end.search(self.source, start)
        self.pos = match.start() if match else len(self.source)
        if match and not LINE_BREAK.match(self.source, self.pos):
            self._invalid_char()
        return self.source[start : self.pos]

    def _block(self) -> str:
        lines = [self._line_text(_BLOCK_END)]
        while match := _CONTINUATION.match(self.source, self.pos):
            self.line += 1
            self.pos = match.end()
            lines.append(self._line_text(_BLOCK_END))
        return "\n".join(lines)

    def _invalid_escape(self, start: int) -> NoReturn:
        sequence = self.source[start : self.pos].replace("\n", " ").replace("\r", " ")
        self._error("InvalidEscape", f"invalid escape sequence: {sequence}", start)

    def _hex_quad(self, start: int) -> int:
        digits = self.pos
        for _ in range(4):
            if self.pos == len(self.source) or self.source[self.pos] == '"':
                self._invalid_escape(start)
            char = self.source[self.pos]
            self.pos += 1
            if char not in "0123456789abcdefABCDEF":
                self._invalid_escape(start)
        return int(self.source[digits : self.pos], 16)

    def _escape(self, start: int) -> str:
        char = self.source[self.pos]
        self.pos += 1
        if char in _ESCAPES:
            return _ESCAPES[char]
        if char != "u":
            self._invalid_escape(start)
        code = self._hex_quad(start)
        if 0xD800 <= code <= 0xDBFF:
            if not self.source.startswith("\\u", self.pos):
                self._invalid_escape(start)
            self.pos += 2
            low = self._hex_quad(self.pos - 2)
            if not 0xDC00 <= low <= 0xDFFF:
                self._invalid_escape(start)
            code = 0x10000 + ((code - 0xD800) << 10) + low - 0xDC00
        elif 0xDC00 <= code <= 0xDFFF:
            self._invalid_escape(start)
        return chr(code)

    def _quoted(self, start: int) -> str:
        parts = []
        while match := _STRING_SPECIAL.search(self.source, self.pos):
            parts.append(self.source[self.pos : match.start()])
            self.pos = match.start()
            if match[0] == '"':
                self.pos += 1
                return "".join(parts)
            if match[0] != "\\":
                self._invalid_char()
            self.pos += 1
            if self.pos == len(self.source):
                break
            parts.append(self._escape(match.start()))
        self.pos = len(self.source)
        self._error("UnterminatedString", "unterminated string", start)

    def _number(self, start: int) -> int | float:
        match = _NUMBER_TEXT.match(self.source, start)
        assert match is not None
        self.pos = match.end()
        raw = match[0]
        if not _NUMBER.fullmatch(raw):
            self._error("InvalidNumber", "invalid number", start)
        if "." in raw or "e" in raw or "E" in raw:
            number = float(raw)
            if math.isfinite(number):
                return number
        elif len(raw) <= 40:
            # Bound conversion before int() sees an arbitrarily long digit sequence.
            integer = int(raw)
            if MIN_INT <= integer <= MAX_INT:
                return integer
        self._error("NumberOutOfRange", "number out of range", start)

    def next(self, trivia: Trivia) -> _Token:
        source = self.source
        last_content = self.line if self.pos else 0
        while self.pos < len(source):
            char = source[self.pos]
            if match := LINE_BREAK.match(source, self.pos):
                if self.line > last_content and not self.strict:
                    trivia.append(None)
                self.pos = match.end()
                self.line += 1
            elif char in " \t\r":
                self.pos += 1
            elif char == "#" and not self.strict:
                self.pos += 1
                last_content = self.line
                trivia.append(Comment(self._line_text(_COMMENT_END), self.line))
            else:
                break
        else:
            return _Token("eof", self.pos, self.pos, self.line)

        start, line = self.pos, self.line
        self.pos += 1
        if char in "{}[]:,":
            return _Token(char, start, self.pos, line)
        if char == "." and not self.strict and not source[self.pos : self.pos + 1].isdigit():
            return _Token(".", start, self.pos, line)
        if char == '"':
            kind, value = "quoted", self._quoted(start)
        elif match := BARE_KEY.match(source, start):
            self.pos = match.end()
            kind, value = "bare", match[0]
        elif char in "-+.0123456789":
            kind, value = "number", self._number(start)
        elif not self.strict and source.startswith("\\\\", start):
            self.pos += 1
            if line == last_content:
                self._error("InvalidBlockString", "block string must start on its own line", start)
            kind, value = "block", self._block()
        else:
            self._error("UnexpectedChar", f"unexpected character {char!r}", start)
        return _Token(kind, start, self.pos, line, value)


@dataclass(slots=True)
class _Definition:
    token: _Token
    # Only implicit prefixes can acquire more children in this lexical scope.
    children: dict[str, _Definition] | None = None


class Parser:
    def __init__(self, source: str, *, strict: bool = False) -> None:
        self.lexer = _Lexer(source, strict)
        self.trivia: Trivia = []
        self.token = self.lexer.next(self.trivia)
        self.end_line = 0

    def _take(self) -> _Token:
        token = self.token
        self.end_line = self.lexer.line
        self.token = self.lexer.next(self.trivia)
        return token

    def _trivia(self) -> Trivia:
        items, self.trivia = self.trivia, []
        return items

    def _comment(self, line: int) -> Comment | None:
        if self.trivia and self.trivia[0] is not None and self.trivia[0].line == line:
            return self.trivia.pop(0)
        return None

    def _fail(self, token: _Token, msg: str, kind: str = "Syntax") -> NoReturn:
        if token.kind == "eof":
            kind, msg = "UnexpectedEof", "unexpected end of input"
        raise DelinDecodeError(msg, self.lexer.source, token.start, kind, token.end)

    def parse(self) -> Document:
        leading = self._trivia()
        if not self.lexer.strict and self.token.kind == "eof":
            return Document(Node({}), True, trailing_trivia=leading)

        first = self._take()
        if not self.lexer.strict and first.kind in ("bare", "quoted"):
            if self.token.kind == ":" or (self.token.kind == "." and first.end == self.token.start):
                root = self._object(1, (leading, first))
                return Document(root, True, trailing_trivia=self.trivia)
            if first.kind == "bare" and first.value not in _LITERALS:
                self._fail(self.token, "expected '.' or ':' after key")

        root = self._value(first, 0)
        if self.token.kind != "eof":
            self._fail(self.token, "expected end of document")
        return Document(root, False, leading, self._comment(self.end_line), self.trivia)

    def _value(self, token: _Token, depth: int) -> Node:
        if token.kind in ("{", "["):
            if depth >= MAX_DEPTH:
                self._fail(token, DEPTH_ERROR, "DepthLimitExceeded")
            node = self._object(depth + 1) if token.kind == "{" else self._array(depth + 1)
            node.trailing_trivia = self._trivia()
            self._take()
            return node
        if token.kind == "bare" and token.value in _LITERALS:
            return Node(_LITERALS[token.value])
        if token.kind in ("number", "quoted"):
            return Node(token.value)
        if token.kind == "block":
            return Node(token.value, StringStyle.BLOCK)
        self._fail(token, "expected a value")

    def _separator(self, closing: str) -> Comment | None:
        line = self.end_line
        if self.token.kind == ",":
            self._take()
            if self.lexer.strict and self.token.kind == closing:
                self._fail(self.token, "unexpected trailing comma")
        elif self.token.kind != closing:
            if closing == "]":
                self._fail(self.token, "expected ',' or ']' after array element")
            if self.lexer.strict or self.token.line == line:
                self._fail(self.token, "expected ',' or a line break between members")
        return self._comment(line)

    def _array(self, depth: int) -> Node:
        node = Node([])
        while self.token.kind != "]":
            leading = self._trivia()
            value = self._value(self._take(), depth)
            comment = self._separator("]")
            node.items.append(Item(value, leading_trivia=leading, trailing_comment=comment))
            node.value.append(value.value)
        return node

    def _path(self, key: _Token, depth: int) -> list[_Token]:
        segments = []
        while True:
            if key.kind != "quoted" and (self.lexer.strict or key.kind != "bare"):
                self._fail(key, "expected a key")
            segments.append(key)
            if self.token.kind != ".":
                break
            if key.end != self.token.start:
                self._fail(self.token, "expected '.' immediately after key")
            if depth + len(segments) > MAX_DEPTH:
                self._fail(self.token, DEPTH_ERROR, "DepthLimitExceeded")
            dot = self._take()
            if dot.end != self.token.start:
                self._fail(self.token, "expected a key immediately after '.'")
            key = self._take()
        if self.token.kind != ":":
            self._fail(self.token, "expected ':' after key path")
        self._take()
        return segments

    def _object(self, depth: int, first: tuple[Trivia, _Token] | None = None) -> Node:
        closing = "eof" if first else "}"
        node = Node({})
        scope: dict[str, _Definition] = {}
        while first or self.token.kind != closing:
            if first:
                leading, key = first
                first = None
            else:
                leading, key = self._trivia(), self._take()
            segments = self._path(key, depth)
            post_colon = self._trivia()
            value = self._value(self._take(), depth + len(segments) - 1)
            self._insert(scope, node.value, segments, value.value)
            comment = self._separator(closing)
            path = tuple(segment.value for segment in segments)
            node.items.append(Item(value, path, leading, post_colon, comment))
        return node

    def _insert(
        self,
        scope: dict[str, _Definition],
        obj: dict[str, Any],
        segments: list[_Token],
        value: Any,
    ) -> None:
        for index, segment in enumerate(segments):
            key = segment.value
            leaf = index == len(segments) - 1
            if key not in scope:
                if leaf:
                    scope[key] = _Definition(segment)
                    obj[key] = value
                    return
                scope[key] = _Definition(segment, {})
                obj[key] = {}

            previous = scope[key]
            if not leaf and previous.children is not None:
                scope, obj = previous.children, obj[key]
                continue

            was_object = isinstance(obj[key], dict)
            is_object = not leaf or isinstance(value, dict)
            if self.lexer.strict or (
                leaf and previous.children is None and was_object == is_object
            ):
                kind, msg = "DuplicateKey", "duplicate key"
            elif was_object and is_object:
                kind, msg = "ReopenedExplicitObject", "cannot reopen explicit object at key"
            else:
                kind, msg = "PathConflict", "path conflict at key"
            raise DelinDecodeError(
                f"{msg} {json.dumps(key, ensure_ascii=False)}",
                self.lexer.source,
                segment.start,
                kind,
                segment.end,
                (previous.token.start, previous.token.end),
            )
