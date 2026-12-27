# AGENTS.md

Engineering guide for contributors and automated agents working on **Delin** (`.dln`).

## Core Design Invariants

- **Formal grammar as single source of truth**: [delin.abnf](delin.abnf) (RFC 5234) defines every syntactic production and semantic constraint. Lexer, parser, renderer, and tests must stay aligned with [delin.abnf](delin.abnf); update the grammar specification before changing accepted syntax or conflict semantics.
- **Pure static data non-goals**: Delin has zero variables, string interpolation, expressions, functions, `include`/`import` directives, YAML implicit type guessing, or stateful INI/TOML `[section]`/`[[array]]` headers. Every valid document parses in `O(N)` time with zero external I/O into a unique JSON-equivalent data tree.
- **RFC 8259 strict syntactic superset**: Every valid RFC 8259 JSON document (including `\r`/`\n`/`\r\n`/`\t`/space whitespace around delimiters, empty keys `""`, paired UTF-16 surrogate escapes `\uD800..\uDBFF` followed by `\uDC00..\uDFFF`, root scalars/arrays/objects, and compact or pretty layouts) must parse identically as `.dln`.
- **Deterministic semantic rules**: Where RFC 8259 leaves behavior implementation-defined, Delin enforces strict deterministic rules: unique member names per lexical scope (`DuplicateKey`, `PathConflict`, `ReopenedExplicitObject`), valid Unicode scalar values (unpaired UTF-16 surrogates are errors), lossless signed 128-bit integers (`i128`) distinct from finite IEEE 754 `f64` floats (`Decimal`), and bounded container and folded-path nesting depth (`MAX_DEPTH = 128`).
- **Zero runtime dependencies**: The core library and `delin` binary depend only on `std` (`[features] default = []`, with optional `serde = ["dep:serde"]` in [Cargo.toml](Cargo.toml)). Do not add non-optional runtime dependencies to the core crate.
- **Idempotent `parse -> render -> parse` contract**: `format_str(input)` preserves `#` comments, intentional blank lines (collapsing consecutive blank lines to one), `implicit_root`, and folded `KeyPath`s. Formatting any valid `.dln` document twice must produce byte-for-byte identical output, and re-parsing the formatted output must produce an equal `Value`.

## Module Map

| Path                                 | Responsibility                                                                                                                                  |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| [src/lib.rs](src/lib.rs)             | Crate root, module wiring, public re-exports, and convenience functions (`parse`, `parse_value`, `format_str`, JSON helpers, `serde` APIs).     |
| [src/error.rs](src/error.rs)         | `Position`, `Span`, `MAX_DEPTH`, `ErrorKind`, `Error`, `Result`, and single-line caret snippet formatting.                                      |
| [src/value.rs](src/value.rs)         | Semantic data model: `Value`, `Object` (insertion-order `Vec<(String, Value)>`), `Array`, `Number` (`Int(i128)` / `Float(Decimal)`), `Decimal`. |
| [src/doc.rs](src/doc.rs)             | Trivia- and path-folding-preserving CST/DOM: `Document`, `DocNode`, `DocObject`, `DocEntry`, `DocArray`, `DocElement`, `KeyPath`, `Trivia`.     |
| [src/lexer.rs](src/lexer.rs)         | Single-pass `O(N)` UTF-8 scanner tracking `Position`/`Span`, bare/quoted keys, `\\` block strings, numbers, `#` comments, and line breaks.      |
| [src/parser.rs](src/parser.rs)       | `O(N)` recursive-descent parser building `Document` and `Value` with `HashMap`-accelerated per-scope conflict detection and depth bounds.       |
| [src/render.rs](src/render.rs)       | Canonical idempotent renderer (`render_document`, `render_value`, `format_str`) handling flat leaves, `\\` blocks, and hugged object arrays.    |
| [src/json.rs](src/json.rs)           | Strict zero-dependency RFC 8259 JSON parser (`from_json_str`) and compact/pretty emitters (`to_json_string`, `to_json_string_pretty`).          |
| [src/serde_ser.rs](src/serde_ser.rs) | Optional `serde` serialization (`Serialize` impls, `ValueSerializer`, `to_value`, `to_string`) behind `#[cfg(feature = "serde")]`.              |
| [src/serde_de.rs](src/serde_de.rs)   | Optional `serde` deserialization (`Deserialize` impls, `Value` `Deserializer`, `from_value`, `from_str`) behind `#[cfg(feature = "serde")]`.    |
| [src/bin/delin.rs](src/bin/delin.rs) | Zero-dependency `std::env::args` CLI binary (`check`, `fmt`, `to-json`, `from-json`, `--help`, `--version`).                                    |

## Coding and Repository Conventions

- **Edition and MSRV**: Rust 2024 edition with MSRV `1.85` ([Cargo.toml](Cargo.toml)); keep code compatible with both `default` and `--all-features`.
- **Single-pass and allocation discipline**: Keep lexing, parsing, and conflict checking `O(N)` in input size; never add backtracking passes or global regex engines.
- **Formatting**: Follow [rustfmt.toml](rustfmt.toml), [taplo.toml](taplo.toml), and [.editorconfig](.editorconfig). Keep each prose paragraph and list item's prose in Markdown files on a single source line, and use repository-relative links for intra-repo references.
- **Spelling**: Keep [typos.toml](typos.toml) minimal (`delin` and `dln` are registered) and run `typos` after editing docs, comments, or identifiers.

## Mandatory Verification Commands

Run all of the following checks before finishing any change:

```sh
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo clippy --all-targets --all-features -- -D warnings
cargo test
cargo test --all-features
taplo fmt --check
typos
```
