# Changelog

All significant user-visible changes to the Delin Go module (`github.com/delin-lang/delin/go`) will be documented in this file.

## Unreleased

### Bug fixes

* Treat standalone CR (`\r` not followed by `\n`) as horizontal whitespace rather than a line break, reserving line breaks for greedy CRLF (`\r\n`) and LF (`\n`). Standalone CR advances column by one without incrementing line, preserves RFC 8259 JSON whitespace compatibility, cannot separate object members or bound `\\` block strings, and returns `ErrControlChar` (`U+000D`) inside `#` comments and `\\` block lines with aligned diagnostic snippets.

### New features

* Add zero-dependency Go 1.24+ library (`github.com/delin-lang/delin/go/delin`) implementing `spec/delin.abnf` parsing, semantic `Value`/`Object`/`Int128`/`Decimal` types, strict RFC 8259 JSON conversion (`ToJSON`, `ToJSONIndent`, `ParseJSON`, `FromJSON`), structured caret diagnostics (`*Error`), and `Marshal`/`Unmarshal` (`delin` and `json` struct tags, `Marshaler`/`Unmarshaler`, `encoding.TextMarshaler`/`TextUnmarshaler`).
