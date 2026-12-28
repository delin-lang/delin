# AGENTS.md

Engineering guide for contributors and automated agents working on **Delin** (`.dln`).

## Core Design Invariants

- **Formal grammar as single source of truth**: [spec/delin.abnf](spec/delin.abnf) (RFC 5234) defines every syntactic production and semantic constraint. Lexer, parser, renderer, grammar tests, and syntax highlighting must stay aligned with [spec/delin.abnf](spec/delin.abnf); update the grammar specification before changing accepted syntax or conflict semantics.
- **Pure static data non-goals**: Delin has zero variables, string interpolation, expressions, functions, `include`/`import` directives, YAML implicit type guessing, or stateful INI/TOML `[section]`/`[[array]]` headers. Every valid document parses in `O(N)` time with zero external I/O into a unique JSON-equivalent data tree.
- **RFC 8259 strict syntactic superset**: Every valid RFC 8259 JSON document (including `\r`/`\n`/`\r\n`/`\t`/space whitespace around delimiters, empty keys `""`, paired UTF-16 surrogate escapes `\uD800..\uDBFF` followed by `\uDC00..\uDFFF`, root scalars/arrays/objects, and compact or pretty layouts) must parse identically as `.dln`.
- **Deterministic semantic rules**: Where RFC 8259 leaves behavior implementation-defined, Delin enforces strict deterministic rules: unique member names per lexical scope (`DuplicateKey`, `PathConflict`, `ReopenedExplicitObject`), valid Unicode scalar values (unpaired UTF-16 surrogates are errors), lossless signed 128-bit integers (`i128`) distinct from finite IEEE 754 `f64` floats (`Decimal`), and bounded container and folded-path nesting depth (`MAX_DEPTH = 128`).
- **Zero runtime dependencies**: The core library ([crates/delin](crates/delin)), `delin` CLI ([crates/delin-cli](crates/delin-cli)), and VS Code / TextMate package ([editors/vscode](editors/vscode)) depend only on standard libraries (`std` / Node built-ins), with optional `serde = ["dep:serde"]` in [crates/delin/Cargo.toml](crates/delin/Cargo.toml). Do not add non-optional runtime dependencies.
- **Idempotent `parse -> render -> parse` contract**: `format_str(input)` preserves `#` comments, intentional blank lines (collapsing consecutive blank lines to one), `implicit_root`, and folded `KeyPath`s. Formatting any valid `.dln` document twice must produce byte-for-byte identical output, and re-parsing the formatted output must produce an equal `Value`.

## Monorepo Component Map

| Path                                                                                           | Responsibility                                                                                                                                           |
| ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Cargo.toml](Cargo.toml)                                                                       | Workspace root (`resolver = "2"`, members [crates/delin](crates/delin) and [crates/delin-cli](crates/delin-cli), shared `[workspace.package]` metadata). |
| [spec/delin.abnf](spec/delin.abnf)                                                             | Normative RFC 5234 formal grammar and semantic constraint specification.                                                                                 |
| [crates/delin/Cargo.toml](crates/delin/Cargo.toml)                                             | Core `delin` library manifest (`default = []`, optional `serde = ["dep:serde"]`).                                                                        |
| [crates/delin/src/lib.rs](crates/delin/src/lib.rs)                                             | Crate root, module wiring, public re-exports, and convenience functions (`parse`, `parse_value`, `format_str`, JSON helpers, `serde` APIs).              |
| [crates/delin/src/error.rs](crates/delin/src/error.rs)                                         | `Position`, `Span`, `MAX_DEPTH`, `ErrorKind`, `Error`, `Result`, and single-line caret snippet formatting.                                               |
| [crates/delin/src/value.rs](crates/delin/src/value.rs)                                         | Semantic data model: `Value`, `Object` (insertion-order `Vec<(String, Value)>`), `Array`, `Number` (`Int(i128)` / `Float(Decimal)`), `Decimal`.          |
| [crates/delin/src/doc.rs](crates/delin/src/doc.rs)                                             | Trivia- and path-folding-preserving CST/DOM: `Document`, `DocNode`, `DocObject`, `DocEntry`, `DocArray`, `DocElement`, `KeyPath`, `Trivia`.              |
| [crates/delin/src/lexer.rs](crates/delin/src/lexer.rs)                                         | Single-pass `O(N)` UTF-8 scanner tracking `Position`/`Span`, bare/quoted keys, `\\` block strings, numbers, `#` comments, and line breaks.               |
| [crates/delin/src/parser.rs](crates/delin/src/parser.rs)                                       | `O(N)` recursive-descent parser building `Document` and `Value` with `HashMap`-accelerated per-scope conflict detection and depth bounds.                |
| [crates/delin/src/render.rs](crates/delin/src/render.rs)                                       | Canonical idempotent renderer (`render_document`, `render_value`, `format_str`) handling flat leaves, `\\` blocks, and hugged object arrays.             |
| [crates/delin/src/json.rs](crates/delin/src/json.rs)                                           | Strict zero-dependency RFC 8259 JSON parser (`from_json_str`) and compact/pretty emitters (`to_json_string`, `to_json_string_pretty`).                   |
| [crates/delin/src/serde_ser.rs](crates/delin/src/serde_ser.rs)                                 | Optional `serde` serialization (`Serialize` impls, `ValueSerializer`, `to_value`, `to_string`) behind `#[cfg(feature = "serde")]`.                       |
| [crates/delin/src/serde_de.rs](crates/delin/src/serde_de.rs)                                   | Optional `serde` deserialization (`Deserialize` impls, `Value` `Deserializer`, `from_value`, `from_str`) behind `#[cfg(feature = "serde")]`.             |
| [crates/delin/tests/](crates/delin/tests/)                                                     | Library integration tests (`conflicts_and_errors.rs`, `json_superset.rs`, `real_world_and_render.rs`, `serde_roundtrip.rs`).                             |
| [crates/delin-cli/Cargo.toml](crates/delin-cli/Cargo.toml)                                     | Standalone `delin-cli` binary manifest depending on `delin`.                                                                                             |
| [crates/delin-cli/src/main.rs](crates/delin-cli/src/main.rs)                                   | Zero-dependency `std::env::args` CLI binary (`check`, `fmt`, `to-json`, `from-json`, `--help`, `--version`).                                             |
| [crates/delin-cli/tests/cli.rs](crates/delin-cli/tests/cli.rs)                                 | CLI binary integration tests (`env!("CARGO_BIN_EXE_delin")`).                                                                                            |
| [editors/vscode/package.json](editors/vscode/package.json)                                     | Zero-dependency VS Code / Cursor / Antigravity extension manifest (`vscode-delin`).                                                                      |
| [editors/vscode/language-configuration.json](editors/vscode/language-configuration.json)       | Editor comments, brackets, auto-closing pairs, folding markers, and word pattern configuration.                                                          |
| [editors/vscode/syntaxes/delin.tmLanguage.json](editors/vscode/syntaxes/delin.tmLanguage.json) | Universal TextMate / Shiki grammar (`source.delin`) aligned with [spec/delin.abnf](spec/delin.abnf).                                                     |
| [editors/vscode/tests/grammar.test.mjs](editors/vscode/tests/grammar.test.mjs)                 | Zero-dependency Node test suite (`node --test`) verifying grammar regexes and tokenization scopes.                                                       |

## Coding and Repository Conventions

- **Edition and MSRV**: Rust 2024 edition with MSRV `1.85` ([Cargo.toml](Cargo.toml)); keep code compatible with both `default` and `--all-features`.
- **Single-pass and allocation discipline**: Keep lexing, parsing, and conflict checking `O(N)` in input size; never add backtracking passes or global regex engines.
- **Formatting**: Follow [rustfmt.toml](rustfmt.toml), [taplo.toml](taplo.toml), and [.editorconfig](.editorconfig). Keep each prose paragraph and list item's prose in Markdown files on a single source line, and use repository-relative links for intra-repo references.
- **Spelling**: Keep [typos.toml](typos.toml) minimal (`delin` and `dln` are registered) and run `typos` after editing docs, comments, or identifiers.

## Mandatory Verification Commands

Run all of the following checks before finishing any change:

```sh
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo clippy --workspace --all-targets --all-features -- -D warnings
cargo test --workspace
cargo test --workspace --all-features
RUSTDOCFLAGS="-D warnings" cargo doc --workspace --no-deps --all-features
node --test editors/vscode/tests/grammar.test.mjs
taplo fmt --check
typos
```
