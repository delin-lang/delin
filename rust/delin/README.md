# delin

Zero-dependency Rust parser, value pretty-printer, and RFC 8259 JSON converter for [Delin](https://delin-lang.github.io/delin/) (`.dln`), a line- and lexical-block-delimited static data notation.

Requires Rust 1.85.0 or later (Edition 2024). Targets the Delin 0.1.0 specification ([spec/delin.abnf](../../spec/delin.abnf)). See the [API documentation](https://docs.rs/delin).

```sh
cargo add delin
```

Enable the optional `serde` feature to serialize and deserialize Rust types directly:

```sh
cargo add delin --features serde
```

For comment-, blank-line-, and folded-path-preserving syntax trees (`Document`) and canonical source formatting (`format_str`), use the companion [`delin-edit`](../delin-edit) crate.

## Parse and render Delin values

```rust
let source = "# Local service\nserver.port:8080\nserver.tls:false\n";

// Parse directly into the semantic JSON-equivalent Value tree.
let value = delin::parse(source).unwrap();
assert_eq!(
    delin::to_json(&value),
    r#"{"server":{"port":8080,"tls":false}}"#,
);

// Pretty-print a Value back into idiomatic .dln text.
assert_eq!(
    delin::render_value(&value),
    "server: { port: 8080, tls: false }\n",
);
```

`parse(input)` returns a `Value` directly with insertion-ordered `Object`s, `Array`s, signed 128-bit `Number::Int(i128)` integers, finite `Number::Float(Decimal)` floats, strings, booleans, and `null`.

`render_value(&value)` formats any semantic `Value` directly into canonical `.dln` text without allocating an intermediate syntax tree. Use `render_value_compact(&value)` for single-line compact output without a trailing newline (omitting outer braces on nonempty root objects and folding single-key child objects into dotted paths).

## Convert JSON

```rust
let json = r#"{"port":8080,"query":"SELECT 1\nFROM orders"}"#;
let value = delin::from_json(json).unwrap();
let formatted = delin::render_value(&value);
assert_eq!(
    formatted,
    "port: 8080\nquery:\n  \\\\SELECT 1\n  \\\\FROM orders\n",
);
```

`from_json` parses strict RFC 8259 JSON with the same deterministic bounds as Delin (unique keys per scope, paired UTF-16 surrogates, signed `i128` integers, finite `f64` floats, and `MAX_DEPTH = 128`). Use `to_json` or `to_json_pretty` to emit RFC 8259 JSON.

## Serde integration

With `--features serde`, use `delin::from_str`, `delin::to_string`, `delin::to_string_compact`, `delin::to_value`, and `delin::from_value`:

```rust
use serde::{Deserialize, Serialize};

#[derive(Debug, PartialEq, Serialize, Deserialize)]
struct Service {
    port: u16,
    tls: bool,
}

let cfg: Service = delin::from_str("port: 8080\ntls: true\n").unwrap();
let rendered = delin::to_string(&cfg).unwrap();
assert_eq!(rendered, "port: 8080\ntls: true\n");
```

## License

Dual-licensed under [MIT](../../LICENSE-MIT) or [Apache-2.0](../../LICENSE-APACHE).
