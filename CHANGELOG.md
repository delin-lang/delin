# Changelog

All significant user-visible changes to this project will be documented in this file. Changes to the VS Code extension are tracked separately in [editors/vscode/CHANGELOG.md](editors/vscode/CHANGELOG.md).

## Unreleased

### Breaking changes

* `@delin-lang/delin` (JavaScript): Raise the minimum supported Node.js version from 20 to 22.

### New features

* `@delin-lang/delin` (JavaScript): Export the zero-dependency, browser-safe `@delin-lang/delin/highlight` tokenizer (`tokenizeDelin`).

### Notable changes

* `delin` and `delin-cli` (Rust): Decouple library and command-line tool versions and crates.io releases (`rust-v*.*.*` for `delin`, `delin-cli-v*.*.*` for `delin-cli`).

## v0.1.0 (2026-12-28)

Initial release across the formal grammar, cross-language conformance suite, and zero-dependency implementations:

* Formal RFC 5234 ABNF grammar specification ([spec/delin.abnf](spec/delin.abnf)) and cross-language conformance suite ([conformance](conformance)).
* `delin` (Rust): Zero-dependency parser, trivia- and path-folding-preserving `Document` DOM, canonical idempotent formatter, RFC 8259 JSON converter, and optional `serde` integration.
* `delin-cli` (Rust): Zero-dependency `delin` command-line tool (`check`, `fmt`, `to-json`, `from-json`).
* `delin` (Python): Zero-dependency Python 3.10+ package (`loads`, `load`, `dumps`, `dump`, `format_str`, `format_json`, `to_json`, `from_json`) with `py.typed` typing marker and `delin` command-line tool.
* `@delin-lang/delin` (JavaScript / TypeScript): Zero-dependency ESM package with TypeScript declarations (`parse`, `parseDocument`, `format`, `stringify`, `toJson`, `toJsonPretty`, `fromJson`, `formatJson`) and `delin` command-line tool.
