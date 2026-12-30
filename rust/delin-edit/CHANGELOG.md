# Changelog

All significant user-visible changes to the `delin-edit` Rust library crate will be documented in this file.

## Unreleased

## v0.2.1 (2026-12-30)

### Notable changes

* Update lockstep `delin` dependency to `0.2.1`.

## v0.2.0 (2026-12-29)

Initial release (versioned in lockstep with `delin 0.2.0`):

* Companion crate providing the comment-, blank-line-, and folded-path-preserving syntax tree (`Document`, `DocNode`, `DocObject`, `DocEntry`, `DocArray`, `DocElement`, `KeyPath`, `KeySegment`, `StringStyle`, `Trivia`, `TriviaItem`, `Comment`) and canonical idempotent formatter (`parse`, `render_document`, `format_str`), extracted from `delin` so `delin` stays a pure static data library.
* Implements the Delin 0.1.0 specification with greedy CRLF/LF line breaks, standalone CR horizontal whitespace, and `ControlChar` rejection for standalone CR in `#` comments and `\\` block lines.
