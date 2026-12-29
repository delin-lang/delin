# Changelog

All significant user-visible changes to the Delin Tree-sitter grammar (`tree-sitter-delin`) will be documented in this file.

## Unreleased

### Bug fixes

* Treat standalone CR (`\r` not followed by `\n`) as horizontal whitespace rather than a line break in the grammar and external scanner, reserving line breaks for greedy CRLF (`\r\n`) and LF (`\n`) and rejecting standalone CR in member separators, `#` comments, and `\\` block strings (expanding conformance coverage to 24 valid and 24 syntactic rejection fixtures).

### New features

* Add Tree-sitter ABI 15 grammar ([grammar.js](grammar.js)) and stateless C99 external scanner ([src/scanner.c](src/scanner.c)) aligned with [spec/delin.abnf](../../spec/delin.abnf).
* Add highlight, fold, and indent queries ([queries/highlights.scm](queries/highlights.scm), [queries/folds.scm](queries/folds.scm), [queries/indents.scm](queries/indents.scm)).
* Add corpus test suites ([test/corpus](test/corpus)) and zero-dependency Node conformance runner ([test/conformance.mjs](test/conformance.mjs)) covering all 24 valid fixtures, 19 syntactic rejection fixtures, and query compilation checks.
