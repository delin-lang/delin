# delin-edit

Comment-, blank-line-, and folded-path-preserving syntax tree (`Document`) and canonical idempotent formatter for [Delin](https://delin-lang.github.io/delin/) (`.dln`).

Depends solely on [`delin`](../delin) with zero external runtime dependencies. Requires Rust 1.85.0 or later (Edition 2024). Targets the Delin 0.1.0 specification ([spec/delin.abnf](../../spec/delin.abnf)). See the [API documentation](https://docs.rs/delin-edit).

```sh
cargo add delin delin-edit
```

## Parse and format documents

```rust
let source = "# Local service\nserver.port:8080\nserver.tls:false\n";

// Format while preserving comments, blank lines, folded paths, and string styles.
assert_eq!(
    delin_edit::format_str(source).unwrap(),
    "# Local service\nserver.port: 8080\nserver.tls: false\n",
);

// Inspect both the lossless Document tree and the folded semantic Value.
let doc = delin_edit::parse(source).unwrap();
assert_eq!(
    delin::to_json(doc.value()),
    r#"{"server":{"port":8080,"tls":false}}"#,
);
assert_eq!(delin_edit::render_document(&doc), delin_edit::format_str(source).unwrap());
```

`parse(input)` returns a `Document` preserving `#` comments, intentional blank lines (collapsing consecutive blank lines to one), `implicit_root` brace choice, folded `KeyPath`s, and `\\` block string styles. Formatting any valid document twice is byte-for-byte idempotent.

Use `Document::from_value(value)` to construct a comment-free `Document` from a semantic `delin::Value`, and `doc.value()` or `doc.into_value()` to access the underlying `Value`.

## License

Dual-licensed under [MIT](../../LICENSE-MIT) or [Apache-2.0](../../LICENSE-APACHE).
