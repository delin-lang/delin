# delin-cli

Zero-dependency command-line tool (`delin`) for validating, formatting, and converting [Delin](https://delin-lang.github.io/delin/) (`.dln`) static data files. Targets the Delin 0.1.0 specification ([spec/delin.abnf](../../spec/delin.abnf)).

```sh
cargo install delin-cli
```

## Usage

```sh
delin check service.dln
delin fmt service.dln
delin fmt --check service.dln worker.dln
delin fmt --write service.dln worker.dln
delin to-json service.dln
delin to-json --compact service.dln
delin from-json service.json
delin from-json --compact service.json
```

Omit `FILE` or pass `-` to read from standard input (except `fmt --write`, which requires explicit file paths). Pass `--` before file names starting with `-`.

- `check`: Validate `.dln` syntax, key-path conflict rules, numeric bounds, Unicode scalar values, and nesting depth (`MAX_DEPTH = 128`).
- `fmt`: Format `.dln` canonically while preserving `#` comments, intentional blank lines, folded paths, and `\\` raw block strings. Writes to standard output by default; use `--check` in CI or `-w` / `--write` to update files in place.
- `to-json`: Convert `.dln` to RFC 8259 JSON (two-space indented by default, or single-line with `-c` / `--compact`). Pipe straight into tools such as `kubectl apply -f -`.
- `from-json`: Convert strict RFC 8259 JSON to idiomatic `.dln` (pretty-printed by default, or single-line with `-c` / `--compact`).

Use `-h` / `--help` for usage and `-V` / `--version` for the installed version.

## Exit codes

- `0`: Success.
- `1`: Syntax or conflict error, I/O failure, or formatting mismatch under `fmt --check`.
- `2`: Invalid command-line arguments or options.

## License

Dual-licensed under [MIT](../../LICENSE-MIT) or [Apache-2.0](../../LICENSE-APACHE).
