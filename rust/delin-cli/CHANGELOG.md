# Changelog

All significant user-visible changes to the `delin-cli` command-line tool crate will be documented in this file.

## Unreleased

### Breaking changes

* Count only LF and CRLF as line breaks in input and diagnostics. Convert CR-only files before using `delin`.

### Notable changes

* Decouple `delin-cli` versioning and crates.io releases (`delin-cli-v*.*.*`) from the `delin` library crate.

## v0.1.0 (2026-12-28)

Initial release:

* Zero-dependency `delin` command-line binary supporting `check`, `fmt` (stdout, `--check`, `-w`/`--write`), `to-json` (pretty and `-c`/`--compact`), `from-json`, `-h`/`--help`, and `-V`/`--version`.
