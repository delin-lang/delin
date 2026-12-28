# Changelog

All significant user-visible changes to the Delin Tree-sitter grammar (`tree-sitter-delin`) will be documented in this file.

## Unreleased

## v0.1.0 (2026-12-28)

Initial release:

* Tree-sitter ABI 15 grammar ([grammar.js](grammar.js)) and stateless C99 external scanner ([src/scanner.c](src/scanner.c)) aligned with [spec/delin.abnf](../../spec/delin.abnf).
* Highlight, fold, and indent queries ([queries/highlights.scm](queries/highlights.scm), [queries/folds.scm](queries/folds.scm), [queries/indents.scm](queries/indents.scm)).
* Corpus test suites ([test/corpus](test/corpus)) and zero-dependency Node conformance runner ([test/conformance.mjs](test/conformance.mjs)) covering all 24 valid fixtures, 19 syntactic rejection fixtures, and query compilation checks.
