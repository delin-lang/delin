# Changelog

All significant user-visible changes to the Delin Go module (`github.com/delin-lang/delin/go`) will be documented in this file.

## Unreleased

## v0.1.0 (2026-12-28)

Initial release:

* Zero-dependency Go 1.24+ library (`github.com/delin-lang/delin/go/delin`) implementing `spec/delin.abnf` parsing, canonical idempotent formatting (`Format`, `ParseDocument`, `Document`), semantic `Value`/`Object`/`Int128`/`Decimal` types, strict RFC 8259 JSON conversion (`ToJSON`, `ToJSONIndent`, `ParseJSON`, `FromJSON`), structured caret diagnostics (`*Error`), and `Marshal`/`Unmarshal` (`delin` and `json` struct tags, `Marshaler`/`Unmarshaler`, `encoding.TextMarshaler`/`TextUnmarshaler`).
* Zero-dependency `delin` command-line tool (`github.com/delin-lang/delin/go/cmd/delin`) supporting `check`, `fmt`, `to-json`, and `from-json`.
