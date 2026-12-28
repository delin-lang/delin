"""Strict JSON conversion and shared scalar spelling."""

import json
import math
from typing import Any

from ._model import DEPTH_ERROR, MAX_DEPTH, MAX_INT, MIN_INT
from ._parser import Parser


def from_json(s: str) -> Any:
    """Decode strict JSON subject to Delin's key, Unicode, depth and number limits."""
    return Parser(s, strict=True).parse().value


def quote(text: str) -> str:
    if not isinstance(text, str):
        raise TypeError("object keys must be strings")
    text.encode("utf-8")
    return json.dumps(text, ensure_ascii=False)


def scalar(value: Any) -> str:
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, int):
        if not MIN_INT <= value <= MAX_INT:
            raise ValueError("integer out of signed 128-bit range")
        return str(int(value))
    if isinstance(value, float):
        if not math.isfinite(value):
            raise ValueError("non-finite floating-point value")
        if value == 0:
            return "0.0"
        mantissa, marker, exponent = repr(float(value)).partition("e")
        return f"{mantissa}e{int(exponent)}" if marker else mantissa
    if isinstance(value, str):
        return quote(value)
    raise TypeError(f"unsupported value of type {type(value).__name__}")


def to_json(obj: Any, *, pretty: bool = False) -> str:
    """Encode compact JSON or indent by two spaces, without a final newline."""
    out: list[str] = []

    def write(value: Any, depth: int) -> None:
        if not isinstance(value, (dict, list)):
            out.append(scalar(value))
            return
        if depth >= MAX_DEPTH:
            raise ValueError(DEPTH_ERROR)
        mapping = isinstance(value, dict)
        out.append("{" if mapping else "[")
        entries = value.items() if mapping else enumerate(value)
        for index, (key, child) in enumerate(entries):
            if index:
                out.append(",")
            if pretty:
                out.append("\n" + "  " * (depth + 1))
            if mapping:
                out.append(quote(key))
                out.append(": " if pretty else ":")
            write(child, depth + 1)
        if pretty and value:
            out.append("\n" + "  " * depth)
        out.append("}" if mapping else "]")

    write(obj, 0)
    return "".join(out)
