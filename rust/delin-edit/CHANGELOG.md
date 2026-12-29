# Changelog

All significant user-visible changes to the `delin-edit` Rust library crate will be documented in this file.

## Unreleased

### New features

* Introduce the `delin-edit` companion crate providing the comment-, blank-line-, and folded-path-preserving syntax tree (`Document`, `DocNode`, `DocObject`, `DocEntry`, `DocArray`, `DocElement`, `KeyPath`, `KeySegment`, `StringStyle`, `Trivia`, `TriviaItem`, `Comment`) and canonical idempotent formatter (`parse`, `render_document`, `format_str`), extracted from `delin` so `delin` stays a pure static data library.
