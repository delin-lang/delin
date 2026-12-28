# Delin Cross-Language Conformance Suite

Language-agnostic conformance corpus and zero-dependency Node test runner (`toml-test` style) for verifying any **Delin** (`.dln`) parser, formatter, or JSON converter against [spec/delin.abnf](../spec/delin.abnf).

## Directory Layout

| Path                     | Purpose                                                                                                            |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| [valid/](valid)          | Valid fixture triples: `<case>.dln` (input), `<case>.json` (expected semantic JSON), `<case>.fmt.dln` (canonical). |
| [invalid/](invalid)      | Invalid `.dln` inputs (`<case>.dln`) covering lexical, syntax, escape, numeric, and scope-conflict errors.         |
| [runner.mjs](runner.mjs) | Executable Node harness comparing lossless 128-bit integer and finite `f64` ASTs across decoders and formatters.   |

## Runner Protocol

Any implementation can participate by exposing stdin-to-stdout executables:

- **Decoder (`--decoder "<cmd>"`, required)**: Reads `.dln` from `stdin`. Must exit `0` and emit equivalent RFC 8259 JSON on `stdout` for every `valid/*.dln` fixture, and must exit non-zero for every `invalid/*.dln` fixture.
- **Formatter (`--formatter "<cmd>"`, optional)**: Reads `.dln` from `stdin` and writes canonical `.dln` on `stdout`, matching `valid/*.fmt.dln` byte-for-byte.
- **JSON Converter (`--from-json "<cmd>"`, optional)**: Reads `valid/*.json` from `stdin` and writes valid `.dln` on `stdout` whose decoded JSON matches the input fixture.

The runner uses a lossless RFC 8259 structural parser (`BigInt` for integer literals without `.` or `e`/`E`, distinct from floating-point numbers) so decoders are checked for exact 128-bit integer precision (`i128`) and integer-versus-float fidelity.

## Running Against `delin-cli`

```sh
cargo build --manifest-path rust/Cargo.toml --release -p delin-cli
node conformance/runner.mjs \
  --decoder "./rust/target/release/delin to-json" \
  --formatter "./rust/target/release/delin fmt" \
  --from-json "./rust/target/release/delin from-json"
```
