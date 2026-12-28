# Changelog

All significant user-visible changes to the Delin VS Code extension (`delin-lang.vscode-delin`) will be documented in this file.

## Unreleased

### New features

* Add declarative Enter auto-continuation on `\\` raw block string lines (`onEnterRules`), preserving leading indentation and inserting a `\\` marker on the next line.
* Add the `Delin: Toggle \\ Block String` command (Command Palette and `.dln` editor context menu) to wrap/unwrap selected lines as `\\` block strings while preserving relative indentation, blank lines, and Unicode whitespace, or convert a selected single-line JSON quoted string value into a `\\` block string.
* Add the `Delin: Paste as \\ Block String` command to paste clipboard text as dedented `\\` block string lines adapted to cursor context in both VS Code Desktop and VS Code Web.

## v0.1.0 (2026-12-28)

Initial release:

* Standalone TextMate grammar (`source.delin`) covering bare keys, `$`-prefixed meta keys, quoted keys, dotted path folding, Zig-style `\\` raw block strings, RFC 8259 escapes and numbers, and `#` line comments.
* Language configuration for `#` line comments, `{}` and `[]` bracket matching and folding, quote auto-closing, and Delin word selection.
