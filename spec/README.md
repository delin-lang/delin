# Delin Formal Specification

Normative grammar and semantic specification for **Delin** (`.dln`).

## Contents

- [delin.abnf](delin.abnf): Normative RFC 5234 Augmented Backus-Naur Form (ABNF) grammar covering UTF-8 encoding, document root disambiguation, whitespace and `#` comments, lexical `{ ... }` / `[ ... ]` delimiters, dotted key-path folding, per-scope lexical conflict rules, Zig-style `\\` raw block strings, RFC 8259 quoted strings and paired UTF-16 surrogates, exact `i128` integers and finite `f64` decimals, and `MAX_DEPTH = 128`.

## Proposals (non-normative)

- [Human-oriented syntax profile](proposals/syntax-redesign.md): independent additions and possible breaking changes for discussion.
- [Pipe-fenced raw strings](proposals/pipe-fenced-strings.md): a standalone proposal for embedding text and code.

Neither proposal changes the current grammar or describes supported syntax.

## Key Invariants

- **100% RFC 8259 JSON syntactic superset**: Every valid RFC 8259 JSON document (compact or pretty-printed, with root objects, arrays, or scalars, empty keys `""`, and paired UTF-16 surrogate escapes) matches `document` in [delin.abnf](delin.abnf).
- **Case-sensitive RFC 5234 terminals**: All keywords (`true`, `false`, `null`) and delimiters are defined using exact `%x..` code points so productions are strictly case-sensitive under unmodified RFC 5234.
- **Cross-implementation verification**: Conformance test cases verifying implementations against [delin.abnf](delin.abnf) live in [conformance](../conformance).
