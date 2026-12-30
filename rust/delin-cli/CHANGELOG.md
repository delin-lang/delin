# Changelog

All significant user-visible changes to the `delin-cli` command-line tool crate will be documented in this file.

## Unreleased

## v0.1.2 (2026-12-30)

### Notable changes

* Update underlying `delin` and `delin-edit` dependencies to `0.2.1`.

### New features

* Add `-c` / `--compact` to `delin from-json` for single-line compact Delin output.

## v0.1.1 (2026-12-29)

### Notable changes

* Decouple `delin-cli` versioning and crates.io releases (`delin-cli-v*.*.*`) from the `delin` library crate.
* Update underlying `delin` and `delin-edit` dependencies to `0.2.0`.

### Bug fixes

* Normalize `-0.0` to `0.0` in formatted and JSON output via `delin 0.2.0`.
* Treat standalone CR (`\r` not followed by `\n`) as horizontal whitespace rather than a line break and reject standalone CR in `#` comments and `\\` block lines as `ControlChar`.

## v0.1.0 (2026-12-28)

Initial release:

* Zero-dependency `delin` command-line binary supporting `check`, `fmt` (stdout, `--check`, `-w`/`--write`), `to-json` (pretty and `-c`/`--compact`), `from-json`, `-h`/`--help`, and `-V`/`--version`.
