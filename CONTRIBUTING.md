# Contributing

Thank you for contributing to **Delin** (`.dln`).

Design invariants, monorepo component layout, coding style, terminology, and changelog rules for all contributors (human and AI) live in [AGENTS.md](AGENTS.md). Read it before planning or submitting changes.

## Your First Contribution

1. Fork [delin-lang/delin](https://github.com/delin-lang/delin) and create a feature branch from `main`.
2. Make your changes following the invariants and conventions in [AGENTS.md](AGENTS.md).
3. Run `mise run verify` from the repository root to verify all checks and tests pass locally.
4. Open a pull request against `main` with a Conventional Commits title and a concise description of the problem and solution.

## Local Setup

With [mise](https://mise.jdx.dev/) and [rustup](https://rustup.rs/) installed, run the following commands from the repository root. [mise.toml](mise.toml) manages Go, Node.js, Python, Taplo, and typos, while Rust stays managed by `rustup`.

```sh
mise install
rustup component add rustfmt clippy
rustup target add wasm32-unknown-unknown
```

Without `mise`, install toolchains at or above the repository minimums: Rust 1.85+ (with `rustfmt`, `clippy`, and `wasm32-unknown-unknown`), Go 1.24+, Python 3.10+, Node.js 22+, `taplo`, and `typos`.

## Common Tasks

All verification and development tasks are defined in [mise.toml](mise.toml) (`mise tasks` lists every task):

| Command                 | Purpose                                                                      |
| ----------------------- | ---------------------------------------------------------------------------- |
| `mise run fmt`          | Format Rust, Go, and TOML files in place.                                    |
| `mise run lint`         | Run static checks across Rust, Go, Python, JavaScript, TOML, and spelling.   |
| `mise run test`         | Run all unit tests, cross-language conformance, editor, and website tests.   |
| `mise run verify`       | Run both `lint` and `test` (full pre-PR verification).                       |
| `mise run website`      | Start the local website development server.                                  |

For focused iteration, run any subtask directly, such as `mise run lint:rust`, `mise run test:go`, `mise run test:conformance`, `mise run test:editors`, or `mise run test:website`.

GitHub Actions CI runs on Linux (`ubuntu-24.04`) and Windows (`windows-2025`), so run macOS verification locally when developing on macOS.
