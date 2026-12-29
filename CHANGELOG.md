# Specification Changelog

All significant changes to the Delin formal specification ([spec/delin.abnf](spec/delin.abnf)) will be documented in this file.

Implementation and editor changes are tracked in their respective component changelogs:

* Rust library (`delin`): [rust/delin/CHANGELOG.md](rust/delin/CHANGELOG.md)
* Rust syntax-tree formatter library (`delin-edit`): [rust/delin-edit/CHANGELOG.md](rust/delin-edit/CHANGELOG.md)
* Rust command-line tool (`delin-cli`): [rust/delin-cli/CHANGELOG.md](rust/delin-cli/CHANGELOG.md)
* Go module (`github.com/delin-lang/delin/go`): [go/CHANGELOG.md](go/CHANGELOG.md)
* Python package (`delin`): [python/CHANGELOG.md](python/CHANGELOG.md)
* JavaScript / TypeScript package (`@delin-lang/delin`): [js/CHANGELOG.md](js/CHANGELOG.md)
* VS Code extension (`delin-lang.vscode-delin`): [editors/vscode/CHANGELOG.md](editors/vscode/CHANGELOG.md)
* Tree-sitter grammar (`tree-sitter-delin`): [editors/tree-sitter/CHANGELOG.md](editors/tree-sitter/CHANGELOG.md)

## Unreleased

### Notable changes

* Treat standalone CR (`%x0D` not followed by `%x0A`) as horizontal whitespace (`hws-char`) rather than a `line-break`, reserving `line-break` for greedy CRLF (`%x0D.0A`) and LF (`%x0A`). Standalone CR remains valid RFC 8259 whitespace outside strings, comments, and `\\` block strings (advancing column by one without changing the line number), cannot separate object members or supply line breaks around `\\` block strings, and remains a forbidden control character (`ControlChar`) inside `#` comments and `\\` block lines.

## v0.1.0 (2026-12-28)

Initial formal specification:

* Normative RFC 5234 ABNF grammar ([spec/delin.abnf](spec/delin.abnf)) defining explicit `{}` / `[]` containers, implicit top-level objects, bare and quoted keys with dotted path folding, per-scope conflict and closed-object rules, Zig-style `\\` raw block strings, `#` line comments, strict RFC 8259 JSON syntactic superset compatibility, signed 128-bit integers, finite IEEE 754 floats, and `MAX_DEPTH = 128`.
