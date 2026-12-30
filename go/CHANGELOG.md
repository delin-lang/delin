# Changelog

All significant user-visible changes to the Delin Go module (`github.com/delin-lang/delin/go`) will be documented in this file.

## Unreleased

## v0.1.1 (2026-12-30)

### New features

* Add `MarshalCompact` and `FromJSONCompact` for single-line compact Delin serialization with bare keys, omitted nonempty root braces, and folded single-key object chains.

## v0.1.0 (2026-12-29)

Initial release:

* Zero-dependency Go 1.24+ library (`github.com/delin-lang/delin/go/delin`) targeting the Delin 0.1.0 specification with semantic `Value`/`Object`/`Int128`/`Decimal` types, strict RFC 8259 JSON conversion (`ToJSON`, `ToJSONIndent`, `ParseJSON`, `FromJSON`), structured caret diagnostics (`*Error`), and `Marshal`/`Unmarshal` (`delin` and `json` struct tags, `Marshaler`/`Unmarshaler`, `encoding.TextMarshaler`/`TextUnmarshaler`).
