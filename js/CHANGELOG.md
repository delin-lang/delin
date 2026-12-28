# Changelog

All significant user-visible changes to the `@delin-lang/delin` JavaScript / TypeScript package will be documented in this file.

## Unreleased

### Notable changes

* Raise the declared minimum Node.js engine from 20 (EOL) to 22.

### New features

* Export the zero-dependency, browser-safe `@delin-lang/delin/highlight` tokenizer (`tokenizeDelin`) with TypeScript declarations.

## v0.1.0 (2026-12-28)

Initial release:

* Zero-dependency ESM package with TypeScript declarations (`parse`, `parseDocument`, `format`, `stringify`, `toJson`, `toJsonPretty`, `fromJson`, `formatJson`, `Decimal`, `DelinError`).
* Bundled `delin` command-line tool supporting `check`, `fmt`, `to-json`, and `from-json`.
