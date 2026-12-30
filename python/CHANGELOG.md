# Changelog

All significant user-visible changes to the `delin` Python package will be documented in this file.

## Unreleased

## v0.2.1 (2026-12-30)

### New features

* Add `compact=True` keyword option to `dumps` and `dump` for single-line compact Delin serialization with bare keys, omitted nonempty root braces, and folded single-key object chains.

## v0.2.0 (2026-12-29)

### Breaking changes

* Remove `Document`, `parse_document`, `format_str`, and `format_json` in favor of the pure data library API (`loads`, `load`, `dumps`, `dump`, `from_json`, `to_json`).

### Notable changes

* Remove the bundled `delin` console script and `delin.__main__` entrypoint (`python -m delin`) in favor of the standalone Rust `delin-cli` command-line tool.

### Bug fixes

* Treat standalone CR (`\r` not followed by `\n`) as horizontal whitespace rather than a line break, reserving line breaks for greedy CRLF (`\r\n`) and LF (`\n`). Standalone CR advances column by one without incrementing line, preserves RFC 8259 JSON whitespace compatibility, cannot separate object members or bound `\\` block strings, and raises `DelinDecodeError` (`ControlChar`, `U+000D`) inside `#` comments and `\\` block lines with aligned diagnostic snippets.

## v0.1.0 (2026-12-28)

Initial release:

* Zero-dependency Python 3.10+ implementation (`loads`, `load`, `dumps`, `dump`, `parse_document`, `format_str`, `format_json`, `from_json`, `to_json`) with PEP 561 `py.typed` typing marker.
* Bundled `delin` command-line tool (`delin` and `python -m delin`) supporting `check`, `fmt`, `to-json`, and `from-json`.
