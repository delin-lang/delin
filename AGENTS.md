# AGENTS.md

Engineering guide for contributors and automated agents working on **Delin** (`.dln`).

## Core Design Invariants

- **Formal grammar as single source of truth**: [spec/delin.abnf](spec/delin.abnf) (RFC 5234) defines every syntactic production and semantic constraint. Lexer, parser, renderer, conformance fixtures, grammar tests, and syntax highlighting must stay aligned with [spec/delin.abnf](spec/delin.abnf); update the grammar specification before changing accepted syntax or conflict semantics.
- **Pure static data non-goals**: Delin has zero variables, string interpolation, expressions, functions, `include`/`import` directives, YAML implicit type guessing, or stateful INI/TOML `[section]`/`[[array]]` headers. Every valid document parses in `O(N)` time with zero external I/O into a unique JSON-equivalent data tree.
- **RFC 8259 strict syntactic superset**: Every valid RFC 8259 JSON document (including `\r`/`\n`/`\r\n`/`\t`/space whitespace around delimiters, empty keys `""`, paired UTF-16 surrogate escapes `\uD800..\uDBFF` followed by `\uDC00..\uDFFF`, root scalars/arrays/objects, and compact or pretty layouts) must parse identically as `.dln`.
- **Deterministic semantic rules**: Where RFC 8259 leaves behavior implementation-defined, Delin enforces strict deterministic rules: unique member names per lexical scope (`DuplicateKey`, `PathConflict`, `ReopenedExplicitObject`), valid Unicode scalar values (unpaired UTF-16 surrogates are errors), lossless signed 128-bit integers (`i128`) distinct from finite IEEE 754 `f64` floats (`Decimal`), and bounded container and folded-path nesting depth (`MAX_DEPTH = 128`).
- **Zero runtime dependencies**: The core library ([rust/delin](rust/delin)), syntax-tree formatter library ([rust/delin-edit](rust/delin-edit)), `delin-cli` command-line tool ([rust/delin-cli](rust/delin-cli)), WebAssembly bridge ([rust/delin-wasm](rust/delin-wasm)), Go module ([go](go)), Python package ([python](python)), JavaScript/TypeScript package ([js](js)), conformance runner ([conformance/runner.mjs](conformance/runner.mjs)), website ([website](website)), VS Code / TextMate package ([editors/vscode](editors/vscode)), and Tree-sitter grammar package ([editors/tree-sitter](editors/tree-sitter)) depend only on standard libraries (`std` / Go / Python / Node / Web APIs / Tree-sitter C runtime), with optional `serde = ["dep:serde"]` in [rust/delin/Cargo.toml](rust/delin/Cargo.toml). Do not add non-optional runtime dependencies.
- **Idempotent `parse -> render -> parse` contract**: `format_str(input)` preserves `#` comments, intentional blank lines (collapsing consecutive blank lines to one), `implicit_root`, and folded `KeyPath`s. Formatting any valid `.dln` document twice must produce byte-for-byte identical output, and re-parsing the formatted output must produce an equal `Value`.

## Monorepo Component Map

| Path                                                                                           | Responsibility                                                                                                                                                              |
| ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [spec/delin.abnf](spec/delin.abnf)                                                             | Normative RFC 5234 formal grammar and semantic constraint specification.                                                                                                    |
| [conformance](conformance)                                                                     | Cross-language `toml-test`-style conformance suite (`valid/`, `invalid/`) and lossless BigInt AST runner ([conformance/runner.mjs](conformance/runner.mjs)).                |
| [rust/Cargo.toml](rust/Cargo.toml)                                                             | Cargo workspace root (`resolver = "3"`, members `delin`, `delin-edit`, `delin-cli`, `delin-wasm`, shared `[workspace.package]` metadata).                                   |
| [rust/delin/Cargo.toml](rust/delin/Cargo.toml)                                                 | Core pure static data `delin` library manifest (`default = []`, optional `serde = ["dep:serde"]`).                                                                          |
| [rust/delin/src/lib.rs](rust/delin/src/lib.rs)                                                 | Crate root, module wiring, public re-exports (`parse`, `render_value`, JSON helpers, `serde` APIs), and `#[doc(hidden)] pub mod __private`.                                 |
| [rust/delin/src/error.rs](rust/delin/src/error.rs)                                             | `Position`, `Span`, `MAX_DEPTH`, `ErrorKind`, `Error`, `Result`, and single-line caret snippet formatting.                                                                  |
| [rust/delin/src/value.rs](rust/delin/src/value.rs)                                             | Semantic data model: `Value`, `Object` (insertion-order `Vec<(String, Value)>`), `Array`, `Number` (`Int(i128)` / `Float(Decimal)`), `Decimal`.                             |
| [rust/delin/src/lexer.rs](rust/delin/src/lexer.rs)                                             | Single-pass `O(N)` UTF-8 scanner tracking `Position`/`Span`, bare/quoted keys, `\\` block strings, numbers, `#` comments, and line breaks.                                  |
| [rust/delin/src/parser.rs](rust/delin/src/parser.rs)                                           | `O(N)` recursive-descent parser building semantic `Value` directly with `HashMap`-accelerated `Scope` conflict detection and depth bounds.                                  |
| [rust/delin/src/render.rs](rust/delin/src/render.rs)                                           | Canonical value renderer (`render_value`) handling flat leaves, `\\` blocks, and hugged object arrays directly from `&Value`.                                               |
| [rust/delin/src/json.rs](rust/delin/src/json.rs)                                               | Strict zero-dependency RFC 8259 JSON parser (`from_json_str`) and compact/pretty emitters (`to_json_string`, `to_json_string_pretty`).                                      |
| [rust/delin/src/serde_ser.rs](rust/delin/src/serde_ser.rs)                                     | Optional `serde` serialization (`Serialize` impls, `ValueSerializer`, `to_value`, `to_string`) behind `#[cfg(feature = "serde")]`.                                          |
| [rust/delin/src/serde_de.rs](rust/delin/src/serde_de.rs)                                       | Optional `serde` deserialization (`Deserialize` impls, `Value` `Deserializer`, `from_value`, `from_str`) behind `#[cfg(feature = "serde")]`.                                |
| [rust/delin/tests/](rust/delin/tests/)                                                         | Library integration tests (`conformance.rs`, `conflicts_and_errors.rs`, `json_superset.rs`, `real_world_and_render.rs`, `serde_roundtrip.rs`).                              |
| [rust/delin-edit/Cargo.toml](rust/delin-edit/Cargo.toml)                                       | Format- and comment-preserving companion `delin-edit` crate manifest pinning lockstep `delin = "=X.Y.Z"`.                                                                   |
| [rust/delin-edit/src/](rust/delin-edit/src/)                                                   | Trivia- and path-folding-preserving CST (`Document`, `DocNode`, `KeyPath`, `Trivia`), CST parser, and canonical idempotent formatter (`render_document`, `format_str`).     |
| [rust/delin-edit/tests/](rust/delin-edit/tests/)                                               | Companion formatter integration tests (`conformance.rs`, `format_golden.rs`, `golden/*.fmt.dln`).                                                                           |
| [rust/delin-cli/Cargo.toml](rust/delin-cli/Cargo.toml)                                         | Single official standalone `delin-cli` command-line tool manifest depending on `delin` and `delin-edit`.                                                                    |
| [rust/delin-cli/src/main.rs](rust/delin-cli/src/main.rs)                                       | Zero-dependency `std::env::args` `delin` binary (`check`, `fmt`, `to-json`, `from-json`, `--help`, `--version`).                                                            |
| [rust/delin-cli/tests/cli.rs](rust/delin-cli/tests/cli.rs)                                     | Command-line binary integration tests (`env!("CARGO_BIN_EXE_delin")`).                                                                                                      |
| [rust/delin-wasm](rust/delin-wasm)                                                             | Zero-dependency `wasm32-unknown-unknown` FFI bridge (`op = 0..4`) exposing `delin_alloc`, `delin_free`, `delin_run`, `delin_output_ptr`, and `delin_output_len`.            |
| [go](go)                                                                                       | Zero-dependency Go 1.24+ pure static data library (`github.com/delin-lang/delin/go/delin` with `Marshal`/`Unmarshal`, `Parse`, `Int128`/`Decimal`, and JSON helpers).       |
| [python](python)                                                                               | Zero-dependency Python 3.10+ pure static data library (`pyproject.toml`, `src/delin/` parser/renderer/JSON, `tests/test_delin.py`, `tests/_conformance.py`).                |
| [js](js)                                                                                       | Zero-dependency JavaScript/TypeScript ESM pure static data library (`package.json`, `src/index.mjs`, `src/index.d.ts`, `tests/delin.test.mjs`, `tests/_conformance.mjs`).   |
| [editors/vscode/package.json](editors/vscode/package.json)                                     | Zero-dependency VS Code / Cursor / Antigravity extension manifest (`vscode-delin`).                                                                                         |
| [editors/vscode/extension.js](editors/vscode/extension.js)                                     | Hand-authored single-file CommonJS entrypoint (`main` and `browser`) integrating `delin-wasm` diagnostics/formatting and pure-JS block-string commands for Desktop and Web. |
| [editors/vscode/language-configuration.json](editors/vscode/language-configuration.json)       | Editor comments, brackets, auto-closing pairs, folding markers, and word pattern configuration.                                                                             |
| [editors/vscode/syntaxes/delin.tmLanguage.json](editors/vscode/syntaxes/delin.tmLanguage.json) | Universal TextMate / Shiki grammar (`source.delin`) aligned with [spec/delin.abnf](spec/delin.abnf).                                                                        |
| [editors/vscode/tests/](editors/vscode/tests/)                                                 | Zero-dependency Node test suite (`node --test`) verifying grammar tokenization, block-string editing, and `delin-wasm` diagnostics/formatting.                              |
| [editors/tree-sitter](editors/tree-sitter)                                                     | Tree-sitter ABI 15 grammar (`tree-sitter-delin`), stateless C99 external scanner, queries, corpus tests, and conformance script.                                            |
| [website](website)                                                                             | Official static website, interactive format showcases, syntax highlighting anatomy, live WebAssembly playground, Vite asset plugin, and WASM tests.                         |
| [brand](brand)                                                                                 | Official Delin SVG brand kit (`logo-*`, `mark-*`, `wordmark-*`, `favicon.svg`) and usage guidelines.                                                                        |

## Coding and Repository Conventions

- **Language-first repository root**: Keep `Cargo.toml`, `Cargo.lock`, `rustfmt.toml`, and build artifacts inside [rust](rust) rather than at the repository root.
- **Terminology**: Always write "Command-Line Tool" (or "command-line interface") in prose and headings, and `delin-cli` or `delin` for package and binary names rather than a standalone three-letter acronym.
- **Edition and MSRV**: Rust 2024 edition with MSRV `1.85` ([rust/Cargo.toml](rust/Cargo.toml)); keep code compatible with both `default` and `--all-features`.
- **Single-pass and allocation discipline**: Keep lexing, parsing, and conflict checking `O(N)` in input size; never add backtracking passes or global regex engines.
- **Formatting**: Follow [rust/rustfmt.toml](rust/rustfmt.toml), [taplo.toml](taplo.toml), and [.editorconfig](.editorconfig). Keep each prose paragraph and list item's prose in Markdown files on a single source line, align Markdown tables, and use repository-relative links for intra-repo references.
- **Spelling**: Keep [typos.toml](typos.toml) minimal (`delin` and `dln` are registered) and run `typos` after editing docs, comments, or identifiers.
- **Changelog**: Update the root [CHANGELOG.md](CHANGELOG.md) only when [spec/delin.abnf](spec/delin.abnf) changes (conformance test additions do not belong in the specification changelog), and update the relevant component changelog ([rust/delin/CHANGELOG.md](rust/delin/CHANGELOG.md), [rust/delin-edit/CHANGELOG.md](rust/delin-edit/CHANGELOG.md), [rust/delin-cli/CHANGELOG.md](rust/delin-cli/CHANGELOG.md), [go/CHANGELOG.md](go/CHANGELOG.md), [python/CHANGELOG.md](python/CHANGELOG.md), [js/CHANGELOG.md](js/CHANGELOG.md), [editors/vscode/CHANGELOG.md](editors/vscode/CHANGELOG.md), or [editors/tree-sitter/CHANGELOG.md](editors/tree-sitter/CHANGELOG.md)) in the same pull request for significant user-visible changes. Use standard section headings (`Breaking changes`, `Notable changes`, `New features`, `Bug fixes`, and when needed `Improvements` or `Performance improvements`); record non-breaking removals, runtime floor bumps, and packaging changes under `Notable changes`, and keep unreleased components under `## Unreleased` until tagged.

## Local Development with mise

With [mise](https://mise.jdx.dev/) and [rustup](https://rustup.rs/) installed, run these commands from the repository root. The [mise configuration](mise.toml) selects Go, Node.js, Python, Taplo, and typos. Rust uses the active rustup toolchain.

```sh
mise install
rustup component add rustfmt clippy
rustup target add wasm32-unknown-unknown
mise tasks
```

- Run `mise run verify` for all mandatory checks, including Tree-sitter, the website build, and WASM tests.
- Use `mise run check` for static checks and VS Code tests, or `mise run test` for the four language suites and cross-language conformance.
- For focused work, run a task such as `mise run check:rust`, `mise run test:go`, or `mise run test:conformance`.
- Run `mise run fmt` to format Rust, Go, and TOML files in place. Run `mise run build` to build the release Command-Line Tool.
- Run `mise run website:install` before starting the development server with `mise run website:dev`.

## Mandatory Verification Commands

Before finishing any change, run `mise run verify` or run all of the following checks from the repository root.

```sh
cargo fmt --manifest-path rust/Cargo.toml --all -- --check
cargo clippy --manifest-path rust/Cargo.toml --workspace --all-targets -- -D warnings
cargo clippy --manifest-path rust/Cargo.toml --workspace --all-targets --all-features -- -D warnings
cargo test --manifest-path rust/Cargo.toml --workspace
cargo test --manifest-path rust/Cargo.toml --workspace --all-features
RUSTDOCFLAGS="-D warnings" cargo doc --manifest-path rust/Cargo.toml --workspace --no-deps --all-features
cargo build --manifest-path rust/Cargo.toml -p delin-wasm --target wasm32-unknown-unknown --release
cargo build --manifest-path rust/Cargo.toml --release -p delin-cli
node conformance/runner.mjs --decoder "./rust/target/release/delin to-json" --from-json "./rust/target/release/delin from-json"
PYTHONPATH=python/src python3 -m unittest discover -s python/tests -v
PYTHONPATH=python/src node conformance/runner.mjs --decoder "python3 python/tests/_conformance.py to-json" --from-json "python3 python/tests/_conformance.py from-json"
node --test js/tests/delin.test.mjs
node conformance/runner.mjs --decoder "node js/tests/_conformance.mjs to-json" --from-json "node js/tests/_conformance.mjs from-json"
npm --prefix website ci
npm --prefix website run build
node --test editors/vscode/tests/*.test.mjs website/tests/wasm.test.mjs
(cd go && gofmt -l . && go vet ./... && go test -race ./...)
(cd go && go build -o /tmp/delin-go ./internal/conformance) && node conformance/runner.mjs --decoder "/tmp/delin-go to-json" --from-json "/tmp/delin-go from-json" && rm -f /tmp/delin-go
npx --yes tree-sitter-cli@0.26.8 test -p editors/tree-sitter
node editors/tree-sitter/test/conformance.mjs
taplo fmt --check
typos
```

GitHub Actions CI runs on Linux (`ubuntu-24.04`) and Windows (`windows-2025`), so run macOS verification locally before opening or merging changes.
