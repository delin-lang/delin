# Changelog

All significant user-visible changes to the Delin Go module (`github.com/delin-lang/delin/go`) will be documented in this file.

## Unreleased

### Breaking changes

* Treat standalone CR as whitespace between tokens. Only LF and CRLF separate object members, end comments, and introduce raw block lines. A standalone CR in raw block content is an error. Formatting replaces standalone CR in comments with a space.

### New features

* Add zero-dependency Go 1.24+ library (`github.com/delin-lang/delin/go/delin`) implementing `spec/delin.abnf` parsing, canonical idempotent formatting (`Format`, `ParseDocument`, `Document`), semantic `Value`/`Object`/`Int128`/`Decimal` types, strict RFC 8259 JSON conversion (`ToJSON`, `ToJSONIndent`, `ParseJSON`, `FromJSON`), structured caret diagnostics (`*Error`), and `Marshal`/`Unmarshal` (`delin` and `json` struct tags, `Marshaler`/`Unmarshaler`, `encoding.TextMarshaler`/`TextUnmarshaler`).
