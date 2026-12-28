# Delin

**Delin** (`.dln`, from *delineate*) is a line- and lexical-block-delimited, indentation-insensitive static data and configuration language and zero-dependency Rust crate.

## Design Principles

- **Deterministic `Text ⇄ Value/JSON` roundtrip**: Every `.dln` document maps deterministically in `O(N)` time with zero external I/O to a unique JSON-equivalent data tree (`Value`), and every `Value` renders back to idiomatic, canonical `.dln`.
- **Line- and lexical-block-delimited**: Indentation is never semantically significant. Explicit `{ ... }` and `[ ... ]` blocks define lexical scopes, while top-level configuration files can omit the outermost braces.
- **100% strict syntactic superset of RFC 8259 JSON**: Every valid RFC 8259 JSON document (minified or pretty-printed, with `\r`, `\n`, `\r\n`, `\t`, or space whitespace, empty keys `""`, UTF-16 surrogate escapes `\uD800..\uDBFF` + `\uDC00..\uDFFF`, and root scalars, arrays, or objects) is valid `.dln` verbatim.
- **Deterministic semantic validation**: Where RFC 8259 leaves limits or edge cases to implementations, Delin enforces unique keys per lexical scope, valid paired UTF-16 surrogates, exact `i128` integer and finite IEEE 754 `f64` (`Decimal`) numeric bounds, and bounded nesting depth (`MAX_DEPTH = 128`).
- **Explicit non-goals**: Pure static data only. Delin has zero variables, string interpolation, expressions or functions, `include`/`import` directives, implicit type guessing (like unquoted `yes`/`no`/`on`/`off`), and stateful `[section]` or `[[array]]` headers.

## Syntax Tour

A typical configuration file uses an implicit top-level object, `#` line comments, bare keys, dotted path folding, Zig-style `\\` raw block strings, and hugged object arrays:

```dln
# Service configuration
$schema: "https://example.com/service.schema.json"
service: "orders-api"
port: 8080
sample_rate: 0.25
enabled: true

server.http: { host: "0.0.0.0", tls: true }
server.internal: {
  socket: "/var/run/orders.sock"
  workers: 4
}

tags: ["api", "v2"]
"http.status": { "200": "ok", "503": "unavailable" }

version_regex:
  \\\d+\.\d+

health_query:
  \\SELECT id, status
  \\FROM orders
  \\WHERE created_at >= NOW() - INTERVAL '5 minutes'

routes: [{
  method: "GET"
  path: "/health"
}, {
  method: "POST"
  path: "/orders"
}]
```

### Root Values and Implicit Top-Level Object

- **Implicit top-level object**: Top-level `path: value` entries omit outermost `{ ... }`, and an empty, whitespace-only, or comment-only document parses as the empty object `{}`.
- **Arbitrary root values**: Any valid value (`{ ... }`, `[ ... ]`, `"..."`, `\\...`, number, `true`, `false`, or `null`) is valid as a standalone document root. At document root, `true`, `false`, `null`, or `"..."` followed by `.` or `:` starts an implicit top-level object entry, whereas followed only by whitespace, comments, and EOF it parses as a root scalar.

### Keys, Dotted Path Folding, and Conflict Rules

- **Bare keys**: Identifiers matching `[A-Za-z_$][A-Za-z0-9_$-]*` require no quotes (covering standard identifiers and JSON Schema keys such as `$schema`, `$ref`, and `$defs`).
- **Quoted keys**: Any RFC 8259 double-quoted string (`""`, `"200"`, `"a.b"`) is valid as a key. Bare `a` and quoted `"a"` denote the identical decoded key `"a"`.
- **Dotted path folding**: Unquoted `.` separates path segments (`server.http: { host: "0.0.0.0" }` and `"server"."http": ...` fold into `{ "server": { "http": { "host": "0.0.0.0" } } }`), whereas `"a.b": 1` is a single literal key `"a.b"`.
- **Lexical conflict rules (per `{ ... }` or top-level scope)**:
  - Duplicate leaf keys and scalar/array-versus-object collisions are errors.
  - Sibling folded paths sharing an **implicit** intermediate object merge deterministically in source order (`server.http: { ... }` followed by `server.internal: { ... }`).
  - Once a key is closed by an **explicit `{ ... }` literal** (`server: { http: ... }`), any subsequent dotted path traversing `server` in that same scope (`server.internal: ...`) is an error.
  - Conversely, once a key is opened **implicitly** by a dotted path (`server.internal: ...`), a subsequent explicit `server: { ... }` in that same scope is an error. Inner `{ ... }` literals introduce a fresh lexical scope.

### Containers, Numbers, and Comments

- **Objects**: Key-value pairs use `:` (`path : value`). Entries inside `{ ... }` or at the top level are separated by line breaks or `,` (with optional trailing `,`).
- **Arrays**: Elements inside `[ ... ]` must be separated by `,` (line breaks alone do not separate elements); trailing `,` and free line breaks inside `[ ... ]` are permitted.
- **Numbers**: Numbers follow RFC 8259 syntax strictly (no leading `+`, no leading zeros except `0`, no `NaN`/`Infinity`). Literals without a fraction or exponent parse as exact `i128` integers; literals with `.` or `e`/`E` parse as finite IEEE 754 `f64` values (`Decimal`).
- **Comments**: `#` starts a line comment extending to the next line break or EOF.

### Zig-Style `\\` Raw Block Strings

Prefixing lines with `\\` writes zero-escape raw strings (ideal for SQL, shell snippets, or regular expressions such as `\\\d+\.\d+`):

- Each `\\` line must begin on its own line (optional leading spaces/tabs before `\\`) and consumes characters greedily up to the line break or EOF.
- Escape sequences (`\n`, `\"`, `\\`) are not interpreted, and `#`, `,`, `}`, and `]` on a `\\` line are literal string content rather than comments or delimiters.
- `\n` is inserted only between adjacent `\\` lines; the final line break is not included in the value (append an empty `\\` line to include a trailing newline).
- Because `\\` consumes to end of line, an array containing a block-string element places `,` on the following line:

```dln
queries: [
  \\SELECT 1
  ,
  \\SELECT 2
]
```

### Canonical Formatting

The canonical formatter (`delin::format_str` / `delin fmt`) is idempotent and preserves `#` comments, intentional blank lines (collapsing consecutive blank lines to one), `implicit_root`, and folded dotted key paths:

- Short, comment-free scalar arrays and flat objects (including flat inline scalar arrays and up to one level of nested flat sub-objects) render on a single line within 80 columns (`{ host: "0.0.0.0", tls: true }`, `{ name: "config", configMap: { name: "config" } }`, `["api", "v2"]`, `{}`, `[]`).
- Printable multiline strings (without a same-line `#` trailing comment) render as indented `\\` block strings.
- Comment-free arrays of multiline objects format with hugged brackets (`[{\n  ...\n}, {\n  ...\n}]`).

## Rust Library Usage

Add `delin` to `Cargo.toml` (Rust edition 2024, MSRV 1.85, zero runtime dependencies by default; enable `features = ["serde"]` for `serde` integration):

```toml
[dependencies]
delin = "0.1.0"
# Or with serde support:
# delin = { version = "0.1.0", features = ["serde"] }
```

Parse `.dln` documents, inspect semantic values, format canonically, or convert to and from RFC 8259 JSON:

```rust
use delin::{format_str, from_json, parse, parse_value, to_json_pretty};

fn main() -> delin::Result<()> {
    let input = "server.port: 8080\n";

    // Trivia- and path-folding-preserving Document + semantic Value
    let doc = parse(input)?;
    let port = doc
        .value()
        .get("server")
        .and_then(|s| s.get("port"))
        .and_then(|p| p.as_i64());
    assert_eq!(port, Some(8080));

    // Direct semantic Value parsing and canonical formatting
    let value = parse_value(input)?;
    let formatted = format_str("server.port :  8080 , ")?;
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

## CLI Usage

The `delin` binary provides validation, canonical formatting, and JSON conversion (reading `stdin` when `FILE` is omitted or `-`, except `fmt --write` which requires file paths):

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

## Repository Layout

| Component                            | Purpose                                                                                                   |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| [spec/delin.abnf](spec/delin.abnf)   | Normative RFC 5234 formal grammar specification for Delin (`.dln`).                                       |
| [crates/delin](crates/delin)         | Zero-dependency core Rust library crate (`delin`) with optional `serde` integration.                      |
| [crates/delin-cli](crates/delin-cli) | Standalone CLI crate (`delin-cli`) providing the `delin` binary (`check`, `fmt`, `to-json`, `from-json`). |
| [editors/vscode](editors/vscode)     | Zero-dependency VS Code / Cursor / Antigravity extension and universal TextMate / Shiki grammar.          |

## Specification and License

- **Formal specification**: [spec/delin.abnf](spec/delin.abnf) (normative RFC 5234 ABNF grammar).
- **Syntax highlighter**: [editors/vscode](editors/vscode) ([syntaxes/delin.tmLanguage.json](editors/vscode/syntaxes/delin.tmLanguage.json)).
- **License**: Dual-licensed under `MIT OR Apache-2.0`; see [LICENSE-MIT](LICENSE-MIT) and [LICENSE-APACHE](LICENSE-APACHE).
