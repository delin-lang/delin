# delin

Zero-dependency Rust parser, canonical formatter, and RFC 8259 JSON converter for [Delin](https://delin-lang.github.io/delin/) (`.dln`), a line- and lexical-block-delimited static data notation.

Requires Rust 1.85.0 or later (Edition 2024). See the [API documentation](https://docs.rs/delin) and the formal grammar in [spec/delin.abnf](../../spec/delin.abnf).

```sh
cargo add delin
```

Enable the optional `serde` feature to serialize and deserialize Rust types directly:

```sh
cargo add delin --features serde
```

## Parse and format Delin

```rust
let source = "# Local service\nserver.port:8080\nserver.tls:false\n";

// Preserve comments, blank lines, folded paths, and string styles.
let doc = delin::parse(source).unwrap();
assert_eq!(
    delin::format_str(source).unwrap(),
    "# Local service\nserver.port: 8080\nserver.tls: false\n",
);

// Inspect the semantic JSON-equivalent Value tree.
let value = delin::parse_value(source).unwrap();
assert_eq!(
    delin::to_json(&value),
    r#"{"server":{"port":8080,"tls":false}}"#,
);
```

`parse(input)` returns a `Document` CST preserving comments, intentional blank lines (collapsing consecutive blank lines to one), root brace choice, folded `KeyPath`s, and `\\` block string styles. Formatting any valid document twice is byte-for-byte idempotent.

`parse_value(input)` returns a `Value` with insertion-ordered `Object`s, `Array`s, signed 128-bit `Number::Int(i128)` integers, finite `Number::Float(Decimal)` floats, strings, booleans, and `null`.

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

With `--features serde`, use `delin::from_str`, `delin::to_string`, `delin::to_value`, and `delin::from_value`:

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
