# Changelog

All significant user-visible changes to the `@delin-lang/delin` JavaScript / TypeScript package will be documented in this file.

## Unreleased

### Breaking changes

* Remove `Document`, `parseDocument`, `format`, `formatStr`, `formatJson`, and `renderValue` in favor of pure `Value` APIs (`parse`, `stringify`, `fromJson`, `toJson`, `toJsonPretty`).
* Change `toJson` and `toJsonPretty` to accept a `Value` instead of Delin source text or a `Document`, throwing `RangeError` on non-finite numbers.
* Change `fromJson(jsonInput, options?)` to return `ParsedValue` (matching `parse`) instead of a `Document`.

### Notable changes

* Raise the declared minimum Node.js engine from 20 (EOL) to 22.
* Remove the bundled `bin/delin.mjs` binary entrypoint (`delin`) in favor of the standalone Rust `delin-cli` command-line tool.

### New features

* Add `ParseOptions.floatMode` (`"number" | "decimal"`, defaulting to `"number"`) on both `parse` and `fromJson` so callers can opt into `Decimal` instances for lossless float round-trips.
* Export the zero-dependency, browser-safe `@delin-lang/delin/highlight` tokenizer (`tokenizeDelin`) with TypeScript declarations.
* Expose structured UTF-16 span properties (`reason`, `endOffset`, and optional `previous`) on `DelinError` alongside existing `message`, `kind`, `line`, `column`, and `offset` fields.

## v0.1.0 (2026-12-28)

Initial release:

* Zero-dependency ESM package with TypeScript declarations (`parse`, `parseDocument`, `format`, `stringify`, `toJson`, `toJsonPretty`, `fromJson`, `formatJson`, `Decimal`, `DelinError`).
* Bundled `delin` command-line tool supporting `check`, `fmt`, `to-json`, and `from-json`.
