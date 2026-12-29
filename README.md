<p align="left">
  <img src="brand/logo-transparent.svg" width="64" alt="Delin" />
</p>

# Delin (`.dln`)

**Delin** is a line- and lexical-block-delimited, indentation-insensitive static data notation for configs, schemas, and structured documents, with zero-dependency Rust, Go, Python, and JavaScript implementations, a cross-language conformance suite, TextMate highlighter, and live WebAssembly playground.

All implementations and editor packages in this repository target the **Delin 0.1.0** specification ([spec/delin.abnf](spec/delin.abnf)). Package versions evolve independently while the specification stays on `0.1.0`.

## Why Delin

Configuration and structured data formats usually force an uncomfortable tradeoff between machine safety and human readability. Delin eliminates that tradeoff with four core guarantees:

- **Indentation-insensitive lexical safety**: Explicit `{ ... }` and `[ ... ]` blocks define lexical scopes, while top-level files omit outermost braces. Copy-pasting or re-indenting blocks never silently alters structure.
- **100% strict syntactic superset of RFC 8259 JSON**: Every valid JSON document (minified or pretty-printed, with `\r`/`\n`/`\r\n`/`\t`/space whitespace, empty keys `""`, UTF-16 surrogate pairs `\uD800..\uDBFF` + `\uDC00..\uDFFF`, and root scalars, arrays, or objects) is valid `.dln` verbatim.
- **Zero-escape Zig `\\` raw blocks and dotted path folding**: Embed prompts, SQL queries, regular expressions, and Markdown without `\"` or `\\` escaping, and fold deep wrappers such as `spec.template.spec` cleanly while preserving per-scope conflict detection.
- **Deterministic bidirectional roundtrip (`Text ⇄ Value/JSON`)**: Every `.dln` document parses in `O(N)` time with zero external I/O into a unique JSON-equivalent data tree, and formats back into canonical, comment-preserving `.dln`.
- **Explicit non-goals**: Pure static data only. Delin has zero variables, string interpolation, expressions, functions, `include`/`import` directives, YAML implicit type guessing (`yes`/`no`/`on`/`off`), or stateful INI/TOML `[section]`/`[[array]]` headers.

## Delin vs JSON vs YAML vs TOML

| Capability                      | Delin (`.dln`)                             | JSON                          | JSONC / JSON5                 | YAML                                      | TOML                                       |
| ------------------------------- | ------------------------------------------ | ----------------------------- | ----------------------------- | ----------------------------------------- | ------------------------------------------ |
| Indentation sensitivity         | None (lexical `{ ... }` / `[ ... ]`)       | None                          | None                          | High (2-space drift breaks nesting)       | None (stateful header cursor instead)      |
| RFC 8259 JSON superset          | 100% strict syntactic superset             | Native                        | Partial (`JSON5` drops rules) | Partial (diverges on quoting/keys)        | Incompatible                               |
| Line comments (`#`)             | Preserved by canonical formatter           | Forbidden                     | `//` / `/* */` (unformatted)  | Supported (formatter often drops)         | Supported                                  |
| Zero-escape multiline strings   | Line-prefixed `\\` blocks                  | None (`\n` + `\"` escapes)    | Backslash continuation only   | Indented `\|-` / `>-` blocks              | `'''...'''` (vulnerable to `'''` inside)   |
| Dotted key-path folding         | `server.http: { ... }` (conflict-checked)  | None                          | None                          | None                                      | Dotted keys + `[section]` state            |
| Nested `Array<Struct>` syntax   | Hugged `[{ ... }, { ... }]`                | Verbose bracket staircase     | Verbose bracket staircase     | Dash-indent lists (`- key: val`)          | Stateful `[[a.b.c]]` headers               |
| Duplicate & conflict validation | Strict per lexical scope                   | Implementation-defined        | Implementation-defined        | Implementation-defined                    | Rejects duplicates, complex table rules    |
| Numeric precision & types       | Exact `i128` integers + finite `f64` float | Untyped IEEE 754 `number`     | IEEE 754 `number`             | Implicit `yes`/`no`/sexagesimal traps     | `i64` integer + `f64` float                |

### Showcases

#### 1. AI Agent System Prompt and Tool Schema

Delin combines bare JSON Schema keys (`$schema`, `$defs`) with unescaped `\\` multiline prompts containing quotes, backslashes, and Markdown alongside compact hugged test `cases`:

```dln
$schema: "https://example.com/agent-tool.schema.json"
name: "sql-analyst"
$defs.dialect: { enum: ["postgres", "duckdb"] }

system_prompt:
  \\You are a read-only SQL analyst.
  \\Rules:
  \\- Quote identifiers like "created_at" and escape regexes like \d+\.\d+.
  \\- Reject writes (INSERT, UPDATE, DELETE) with JSON {"error": "read_only"}.

cases: [{
  input: "count active orders"
  expect: { dialect: "postgres", read_only: true }
}, {
  input: "drop table orders"
  expect: { error: "read_only", allowed: false }
}]
```

Compare with JSON (requires `\n`, `\"`, and `\\d+\\.\\d+` double-escaping across the prompt) or YAML (`|-` silently truncates or corrupts lines if any pasted snippet loses its indentation column).

#### 2. Database Table and Materialized View Catalog

Mix single-line flat column specs with zero-escape multiline regex and SQL definitions in a single consistent structure:

```dln
catalog: "analytics"
tables: [{
  name: "orders"
  columns: [
    { name: "id", type: "bigint", nullable: false },
    {
      name: "code"
      type: "text"
      check_regex:
        \\^\d{4}-[A-Z]{2}\d+$
    },
  ]
  refresh_sql:
    \\SELECT id, code, created_at
    \\FROM raw.orders
    \\WHERE status != 'cancelled' # keep pending + settled
}]
```

In TOML, nested arrays of tables split into distant `[[tables]]` and `[[tables.columns]]` headers; in YAML, `#` inside unquoted values starts a comment and `status: on` turns into a boolean unless quoted.

#### 3. Cloud and Kubernetes Manifests

Dotted path folding eliminates deep wrapper indentation (`spec.template.spec`) while inline flat objects keep volume and port definitions compact and immune to 2-space paste drift:

```dln
apiVersion: "apps/v1"
kind: "Deployment"
metadata: { name: "orders-api", namespace: "prod" }
spec.replicas: 3
spec.selector.matchLabels: { app: "orders-api" }
spec.template.spec: {
  containers: [{
    name: "orders-api"
    image: "ghcr.io/example/orders:1.4.2"
    ports: [{ containerPort: 8080, name: "http" }]
    volumeMounts: [{ name: "config", mountPath: "/etc/orders" }]
  }]
  volumes: [{ name: "config", configMap: { name: "orders-config" } }]
}
```

#### 4. Multi-Layer Gateway Routing (`Array<Struct>`)

Hugged `[{ ... }, { ... }]` object arrays avoid both JSON's deep bracket staircases and TOML's stateful `[[clusters.routes.upstreams]]` cursor blocks:

```dln
clusters: [{
  name: "edge-us"
  routes: [{
    match: { host: "api.example.com", prefix: "/v2" }
    upstreams: [
      { addr: "10.0.1.10:8080", weight: 80 },
      { addr: "10.0.1.11:8080", weight: 20 },
    ]
  }]
}]
```

## Syntax Tour and Rules

- **Implicit top-level object and arbitrary roots**: Top-level `path: value` entries omit outermost `{ ... }`, and an empty or comment-only document parses as `{}`. Any standalone value (`{ ... }`, `[ ... ]`, `"..."`, `\\...`, number, `true`, `false`, or `null`) is valid as a root document; at document root, `true`, `false`, `null`, or `"..."` followed by `.` or `:` starts an implicit top-level entry.
- **Bare and quoted keys**: Bare keys match `[A-Za-z_$][A-Za-z0-9_$-]*`, covering standard identifiers and JSON Schema keywords (`$schema`, `$defs`, `$ref`). Quoted keys (`""`, `"200"`, `"http.status"`) accept any RFC 8259 string, and bare `a` denotes the identical key as `"a"`.
- **Dotted path folding and conflict rules**: Unquoted `.` folds nested objects (`server.http: { port: 80 }` and `"server"."http": ...`), whereas `"http.status"` is one literal key. Within any lexical scope, duplicate leaf keys, scalar-versus-object collisions, traversing a closed explicit `{ ... }` literal (`server: { ... }` followed by `server.internal: ...`), and reopening an implicit prefix with `server: { ... }` are deterministic errors.
- **Containers, numbers, and comments**: Object members are separated by line breaks or `,` (with optional trailing `,`). Array elements inside `[ ... ]` require `,` separation (line breaks alone never separate array elements) and accept optional trailing `,`. Numbers follow RFC 8259 strictly: literals without `.` or `e`/`E` parse as exact `i128` integers, while literals with `.` or `e`/`E` parse as finite IEEE 754 `f64` decimals. `#` starts a line comment extending to the next line break or EOF.
- **Zig-style `\\` raw block strings**: Each `\\` line starts on its own line (optional leading spaces or tabs) and consumes characters greedily to EOL/EOF with zero escape processing (`#`, `,`, `}`, and `]` are literal text). `\n` joins adjacent `\\` lines without a trailing newline unless an empty `\\` line is appended; array elements using `\\` place `,` on the following line.
- **Syntax highlighting**: The TextMate grammar in [editors/vscode/syntaxes/delin.tmLanguage.json](editors/vscode/syntaxes/delin.tmLanguage.json) (`source.delin`) gives distinct scopes to path-folding `.` accessors (`punctuation.accessor.dot.delin`), literal quoted keys (`support.type.property-name.quoted.delin`), `$`-prefixed meta keys (`support.type.property-name.meta.delin`), raw `\\` blocks (`punctuation.definition.string.block.delin` + `string.unquoted.block.delin`), RFC 8259 escapes, and illegal mid-line `\\`.

## Monorepo Layout

| Component                                  | Purpose                                                                                                                 |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| [spec/delin.abnf](spec/delin.abnf)         | Normative RFC 5234 formal grammar and semantic rules for Delin (`.dln`).                                                |
| [conformance](conformance)                 | Cross-language `toml-test`-style conformance fixtures (`valid/`, `invalid/`) and lossless BigInt AST runner.            |
| [rust/delin](rust/delin)                   | Zero-dependency core pure static data Rust library (`delin`) with optional `serde` integration.                         |
| [rust/delin-edit](rust/delin-edit)         | Comment- and folded-path-preserving syntax tree (`Document`) and canonical formatter (`delin-edit`) over `delin`.       |
| [rust/delin-cli](rust/delin-cli)           | Single official command-line tool (`delin-cli`) providing the `delin` binary (`check`, `fmt`, `to-json`, `from-json`).  |
| [rust/delin-wasm](rust/delin-wasm)         | Zero-dependency WebAssembly bridge (`delin-wasm`) targeting `wasm32-unknown-unknown`.                                   |
| [go](go)                                   | Zero-dependency Go 1.24+ pure data library (`github.com/delin-lang/delin/go/delin`).                                    |
| [python](python)                           | Zero-dependency Python 3.10+ pure data library (`delin`) with PEP 561 `py.typed` metadata.                              |
| [js](js)                                   | Zero-dependency JavaScript/TypeScript ESM pure data library (`@delin-lang/delin`).                                      |
| [editors/vscode](editors/vscode)           | Zero-dependency VS Code / Cursor / Antigravity extension (`delin-wasm`) and universal TextMate / Shiki grammar.         |
| [editors/tree-sitter](editors/tree-sitter) | Tree-sitter ABI 15 grammar (`tree-sitter-delin`), C99 external scanner, queries, and corpus/conformance tests.          |
| [website](website)                         | Official static website, interactive format showcases, syntax highlighting anatomy, and live WebAssembly playground.    |
| [brand](brand)                             | Official SVG brand kit (`logo-*`, `mark-*`, `wordmark-*`, `favicon.svg`) and usage guidelines.                          |

## Rust Library Usage

Add `delin` to `Cargo.toml` (Rust edition 2024, MSRV 1.85, zero runtime dependencies by default; enable `features = ["serde"]` for `serde` integration), and add `delin-edit` when you need comment- and path-folding-preserving `Document` formatting (`format_str`):

```toml
[dependencies]
delin = "0.2.0"
# Or with serde support:
# delin = { version = "0.2.0", features = ["serde"] }
# For comment-preserving CST and canonical formatting:
# delin-edit = "0.2.0"
```

Parse `.dln` documents into semantic values, render canonical `.dln`, format source text while preserving comments, or convert to and from RFC 8259 JSON:

```rust
use delin::{from_json, parse, render_value, to_json_pretty};

fn main() -> delin::Result<()> {
    let input = "server.port: 8080\n";

    // Direct semantic Value parsing and rendering
    let value = parse(input)?;
    let port = value
        .get("server")
        .and_then(|s| s.get("port"))
        .and_then(|p| p.as_i64());
    assert_eq!(port, Some(8080));
    assert_eq!(render_value(&value), "server: { port: 8080 }\n");

    // Comment- and folded-path-preserving formatting via delin-edit
    let formatted = delin_edit::format_str("server.port :  8080 , ")?;
    assert_eq!(formatted, "server.port: 8080\n");

    // Strict RFC 8259 JSON roundtrip (compact `to_json` is also available)
    let json = to_json_pretty(&value);
    let roundtrip = from_json(&json)?;
    assert_eq!(value, roundtrip);
    Ok(())
}
```

With the optional `serde` feature enabled, `delin::from_str`, `delin::to_string`, `delin::from_value`, and `delin::to_value` deserialize and serialize Rust types directly:

```rust
use serde::{Deserialize, Serialize};

#[derive(Debug, PartialEq, Serialize, Deserialize)]
struct ServiceConfig {
    port: u16,
}

fn main() -> delin::Result<()> {
    let cfg: ServiceConfig = delin::from_str("port: 8080\n")?;
    let text = delin::to_string(&cfg)?;
    assert_eq!(text, "port: 8080\n");
    Ok(())
}
```

## Go Library Usage

Add `github.com/delin-lang/delin/go` (Go 1.24+, zero runtime dependencies; see [go/README.md](go/README.md) for `Parse`, `Int128`/`Decimal`, and JSON helpers):

```sh
go get github.com/delin-lang/delin/go@latest
```

```go
package main

import (
	"fmt"

	"github.com/delin-lang/delin/go/delin"
)

type Config struct {
	Port int `delin:"port"`
}

func main() {
	var cfg Config
	if err := delin.Unmarshal([]byte("port: 8080\n"), &cfg); err != nil {
		panic(err)
	}
	fmt.Println(cfg.Port)
}
```

## Python Library Usage

Install `delin` on Python 3.10+ (zero runtime dependencies; see [python/README.md](python/README.md) for stream APIs and JSON helpers):

```sh
python -m pip install delin
```

```python
import delin

config = delin.loads("server.port: 8080\n")
assert config["server"]["port"] == 8080
assert delin.dumps(config) == "server: { port: 8080 }\n"
```

## JavaScript / TypeScript Usage

Install `@delin-lang/delin` on Node.js 22+ (zero runtime dependencies, ES modules with TypeScript declarations; see [js/README.md](js/README.md)):

```sh
npm install @delin-lang/delin
```

```js
import { parse, stringify, toJson } from "@delin-lang/delin";

const config = parse("server.port: 8080\n");
console.log(config.server.port, toJson(config));
console.log(stringify(config));
```

## Command-Line Tool (`delin-cli`)

The `delin` binary (installed from [rust/delin-cli](rust/delin-cli)) validates, formats, and converts `.dln` and JSON streams (reading `stdin` when `FILE` is omitted or `-`, except `fmt --write` which requires file paths):

```sh
delin check [FILE...]               # Validate .dln syntax and conflict rules
delin fmt [FILE]                    # Format .dln canonically to stdout
delin fmt --check [FILE...]         # Verify canonical formatting without modifying files
delin fmt -w | --write FILE...      # Format .dln files in place
delin to-json [-c|--compact] [FILE] # Convert .dln to pretty or compact RFC 8259 JSON
delin from-json [FILE]              # Convert strict RFC 8259 JSON to idiomatic .dln
delin --help                        # Print usage information (-h)
delin --version                     # Print version (-V)
```

## Cross-Language Conformance Suite

Verify any `.dln` decoder or JSON converter against [conformance](conformance) using [conformance/runner.mjs](conformance/runner.mjs):

```sh
cargo build --manifest-path rust/Cargo.toml --release -p delin-cli
node conformance/runner.mjs \
  --decoder "./rust/target/release/delin to-json" \
  --from-json "./rust/target/release/delin from-json"
```

## Contributing

Run `mise run verify` from the repository root to check all implementations, the editors, and the website. See the [contributor guide](AGENTS.md#local-development-with-mise) for setup, focused tasks, and equivalent commands without mise.

## License

Dual-licensed under `MIT OR Apache-2.0`; see [LICENSE-MIT](LICENSE-MIT) and [LICENSE-APACHE](LICENSE-APACHE).
