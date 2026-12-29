# Changelog

All significant user-visible changes to the `@delin-lang/delin` JavaScript / TypeScript package will be documented in this file.

## Unreleased

### Breaking changes

* Treat standalone CR as whitespace between tokens. Only LF and CRLF separate object members, end comments, and introduce raw block lines. A standalone CR in raw block content is an error. Formatting replaces standalone CR in comments with a space.

### Notable changes

* Raise the declared minimum Node.js engine from 20 (EOL) to 22.
* Remove the bundled `bin/delin.mjs` binary entrypoint (`delin`) in favor of the standalone Rust `delin-cli` command-line tool.

### New features

* Export the zero-dependency, browser-safe `@delin-lang/delin/highlight` tokenizer (`tokenizeDelin`) with TypeScript declarations.
* Expose structured UTF-16 span properties (`reason`, `endOffset`, and optional `previous`) on `DelinError` alongside existing `message`, `kind`, `line`, `column`, and `offset` fields.

## v0.1.0 (2026-12-28)

Initial release:

* Zero-dependency ESM package with TypeScript declarations (`parse`, `parseDocument`, `format`, `stringify`, `toJson`, `toJsonPretty`, `fromJson`, `formatJson`, `Decimal`, `DelinError`).
* Bundled `delin` command-line tool supporting `check`, `fmt`, `to-json`, and `from-json`.
