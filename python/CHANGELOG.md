# Changelog

All significant user-visible changes to the `delin` Python package will be documented in this file.

## Unreleased

### Breaking changes

* Treat standalone CR as whitespace between tokens. Only LF and CRLF separate object members, end comments, and introduce raw block lines. A standalone CR in raw block content is an error. Formatting replaces standalone CR in comments with a space.

### Notable changes

* Remove the bundled `delin` console script and `delin.__main__` entrypoint (`python -m delin`) in favor of the standalone Rust `delin-cli` command-line tool.

## v0.1.0 (2026-12-28)

Initial release:

* Zero-dependency Python 3.10+ implementation (`loads`, `load`, `dumps`, `dump`, `parse_document`, `format_str`, `format_json`, `from_json`, `to_json`) with PEP 561 `py.typed` typing marker.
* Bundled `delin` command-line tool (`delin` and `python -m delin`) supporting `check`, `fmt`, `to-json`, and `from-json`.
