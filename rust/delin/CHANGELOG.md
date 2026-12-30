# Changelog

All significant user-visible changes to the `delin` Rust library crate will be documented in this file.

## Unreleased

## v0.2.1 (2026-12-30)

### New features

* Add `render_value_compact` and optional `serde` `to_string_compact` for single-line compact Delin serialization with bare keys, omitted nonempty root braces, and folded single-key object chains.

## v0.2.0 (2026-12-29)

### Breaking changes

* Extract the comment-, blank-line-, and folded-path-preserving syntax tree (`Document`, `DocNode`, `DocObject`, `DocEntry`, `DocArray`, `DocElement`, `KeyPath`, `KeySegment`, `StringStyle`, `Trivia`, `TriviaItem`, `Comment`) and source formatter (`format_str`, `render_document`) into the companion `delin-edit` crate.
* Change `delin::parse` (and `Value::from_str`) to parse directly into `Value` with zero syntax-tree or trivia allocations, and remove `parse_value`.

### Notable changes

* Decouple `delin` versioning and crates.io releases (`rust-v*.*.*`) from `delin-cli`.

### Bug fixes

* Treat standalone CR (`\r` not followed by `\n`) as horizontal whitespace (`hws-char`) rather than a line break, reserving line breaks for greedy CRLF (`\r\n`) and LF (`\n`). Standalone CR remains valid RFC 8259 JSON whitespace (advancing column by one without incrementing line), cannot separate object members or bound `\\` block strings, and is rejected as `ErrorKind::ControlChar('\r')` inside `#` comments and `\\` block lines with aligned caret diagnostics.
* Normalize `-0.0` to `0.0` in `Decimal`'s `Display` output so canonical formatting matches `Decimal` equality/hashing and the Python and JavaScript implementations.

## v0.1.0 (2026-12-28)

Initial release:

* Zero-dependency parser (`parse`, `parse_value`) building either a trivia- and path-folding-preserving `Document` or semantic `Value` (`i128` integers, finite `Decimal` floats, insertion-ordered `Object`, `Array`, strings, booleans, and `null`).
* Canonical idempotent formatter (`format_str`, `render_document`, `render_value`) preserving comments, intentional blank lines, folded key paths, and Zig-style `\\` raw block strings.
* Strict zero-dependency RFC 8259 JSON conversion (`from_json`, `to_json`, `to_json_pretty`).
* Optional `serde` serialization and deserialization (`from_str`, `to_string`, `to_value`, `from_value`) behind the `serde` feature.
