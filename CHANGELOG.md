# Specification Changelog

All significant changes to the Delin formal grammar ([spec/delin.abnf](spec/delin.abnf)) and cross-language conformance suite ([conformance](conformance)) will be documented in this file.

Implementation and editor changes are tracked in their respective component changelogs:

* Rust library (`delin`): [rust/delin/CHANGELOG.md](rust/delin/CHANGELOG.md)
* Rust command-line tool (`delin-cli`): [rust/delin-cli/CHANGELOG.md](rust/delin-cli/CHANGELOG.md)
* Python package (`delin`): [python/CHANGELOG.md](python/CHANGELOG.md)
* JavaScript / TypeScript package (`@delin-lang/delin`): [js/CHANGELOG.md](js/CHANGELOG.md)
* VS Code extension (`delin-lang.vscode-delin`): [editors/vscode/CHANGELOG.md](editors/vscode/CHANGELOG.md)

## Unreleased

### Conformance suite

* Expand the cross-language conformance suite from 20 to 59 fixtures (24 valid, 35 invalid) covering root disambiguation, CRLF/CR line breaks, array and EOF `\\` block strings, Unicode and control characters in comments and blocks, nested scope isolation, float edge values, `i128` / `f64` overflow, invalid escapes and surrogates, key-path grammar boundaries, and exact `MAX_DEPTH = 128` container and folded-path limits.

## v0.1.0 (2026-12-28)

Initial formal specification and conformance suite:

* Normative RFC 5234 ABNF grammar ([spec/delin.abnf](spec/delin.abnf)) defining explicit `{}` / `[]` containers, implicit top-level objects, bare and quoted keys with dotted path folding, per-scope conflict and closed-object rules, Zig-style `\\` raw block strings, `#` line comments, strict RFC 8259 JSON syntactic superset compatibility, signed 128-bit integers, finite IEEE 754 floats, and `MAX_DEPTH = 128`.
* Cross-language conformance suite ([conformance](conformance)) with valid and invalid fixtures and a lossless BigInt verification runner ([conformance/runner.mjs](conformance/runner.mjs)).
