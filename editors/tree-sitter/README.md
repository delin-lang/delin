# tree-sitter-delin

Tree-sitter ABI 15 grammar, stateless C external scanner, and editor queries (`source.delin`) for **Delin** (`.dln`), targeting the Delin 0.1.0 specification ([spec/delin.abnf](../../spec/delin.abnf)).

## Capabilities

- **Full root and container syntax**: Supports explicit `{ ... }` objects, implicit top-level objects, empty or comment-only documents, root scalars, and root `\\` block strings, disambiguating root keywords (`true`, `false`, `null`) and quoted strings against implicit member keys (`true: 1`, `"a": 1`).
- **Dotted paths and RFC 8259 strings**: Distinguishes `bare_key`, `quoted_key`, and `$`-prefixed meta keys across dotted `path` segments, and enforces single-line double-quoted strings with RFC 8259 `escape_sequence` validation.
- **Line-aware separators and Zig-style `\\` raw block strings**: Uses a stateless C99 external scanner ([src/scanner.c](src/scanner.c)) to enforce newline-or-comma object member separation (`{ a: 1 b: 2 }` is rejected), require line breaks before `\\` block strings, treat `#`, `,`, `}`, and `]` on `\\` lines as literal content, and preserve `#` comments as syntax nodes.
- **Editor queries**: Provides standard highlight and fold queries ([queries/highlights.scm](queries/highlights.scm), [queries/folds.scm](queries/folds.scm)), plus Neovim (`nvim-treesitter`) indent queries ([queries/indents.scm](queries/indents.scm) using `@indent.begin`, `@indent.branch`, and `@indent.end`).

## Package Layout

- [tree-sitter.json](tree-sitter.json) — Grammar metadata (`delin`, scope `source.delin`, file type `dln`, injection pattern `^(delin|dln)$`).
- [grammar.js](grammar.js) and [src/scanner.c](src/scanner.c) — Grammar definition and stateless C99 external scanner.
- [src/](src) — Pre-generated Tree-sitter ABI 15 parser artifacts (`parser.c`, `grammar.json`, `node-types.json`, `tree_sitter/`).
- [queries/](queries) — Highlight, fold, and indent queries (`highlights.scm`, `folds.scm`, `indents.scm`).
- [test/corpus/](test/corpus) and [test/conformance.mjs](test/conformance.mjs) — Tree-sitter corpus suites and cross-repository conformance runner.

## Regenerating and Testing

Generate ABI 15 parser artifacts and run the corpus and conformance suites from `editors/tree-sitter`:

```sh
npx --yes tree-sitter-cli@0.26.8 generate --abi 15
npx --yes tree-sitter-cli@0.26.8 test
node test/conformance.mjs
```

From the repository root:

```sh
npx --yes tree-sitter-cli@0.26.8 test -p editors/tree-sitter
node editors/tree-sitter/test/conformance.mjs
```
