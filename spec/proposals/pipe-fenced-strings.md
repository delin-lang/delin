# Proposal: pipe-fenced raw strings

**Status: for discussion, not part of Delin 0.1.0.** The [current grammar](../delin.abnf) remains authoritative.

Delin's `\\` lines make every byte after the prefix explicit. They work well for short strings, but copying a long query between a SQL client and a Delin file requires adding or removing a prefix on every line. Could we support pasting a whole block without giving indentation control over where the value ends?

## Example

```text
database: {
  query: |sql
    SELECT id, name
    FROM users
    WHERE active = 1
  |
  timeout: 30
}
```

The value of `database.query` is `"SELECT id, name\nFROM users\nWHERE active = 1"`. The optional `sql` tag is an editor hint, not a type. Removing it leaves the value unchanged. No highlighting engine, interpolation, execution or external lookup is required.

## Finding the boundary

Borrow the [tagged pipe syntax from D2](https://d2lang.com/tour/text/), but recognize a closer only on its own line. A shell pipeline, a Markdown table or a SQL concatenation operator does not require escaping.

- In value position, read one or more consecutive `|` characters, an optional `=` for exact indentation, then an optional tag matching `[A-Za-z][A-Za-z0-9_+.-]*`. Only spaces or tabs may follow before the required line break.
- Close on the first line containing exactly the opening number of pipes and nothing else except optional leading and trailing spaces or tabs. EOF may immediately follow the closing line. Report an unterminated block at its opener if no closer is found.
- Treat every other line as data, including `#` comments, braces, backslashes and shorter or longer runs of pipes. Apply the existing `block-char` restrictions. Count the pipes on each candidate line once, rather than repeatedly searching for a delimiter.
- The closing line break remains available to separate object members. In arrays, a required comma goes on the next line. Neither comments nor commas can share the closing line.

To include a literal single-pipe line, use two pipes:

```text
example: ||dln
  query: |sql
    SELECT a || b FROM t
  |
||
```

## Turning lines into a value

Join content lines with LF, as for `\\` lines. Neither fence contributes a newline. An empty block yields `""`; one line `hello` yields `"hello"`; an extra empty line before the closer yields `"hello\n"`. Both LF and CRLF source line breaks work.

By default, remove the longest common prefix of spaces and tabs from lines containing non-whitespace text. Compare characters, not display columns. Treat whitespace-only lines as empty in this mode. Never trim trailing spaces from nonblank lines. The position of the closing fence has no effect on the result.

This makes uniformly reindenting a block convenient, but it cannot distinguish layout from intentional common indentation. For example, pasting a single indented Python statement would lose its leading spaces. Use `|=` to keep all spaces and tabs, including whitespace-only lines:

```text
fragment: |=python
    return answer
|
```

The result is `"    return answer"`. Exact mode affects indentation only; the same line break rules apply. A formatter must not reindent exact content. In either mode it must preserve the parsed value, retain the tag when editing syntax and produce identical output on a second pass. A value-only renderer can keep emitting existing string syntax.

## Decision for maintainers

Is the extra spelling worth the copy-and-paste benefit? A smaller alternative is to make all fenced blocks exact, omit `=`, and leave indentation removal to editors. That avoids implicit whitespace changes but makes nested blocks less convenient. In either case, keep `\\` lines for short strings and delimiter-free input.

If accepted, update the normative grammar first and coordinate the parsers, formatter, editor grammars and shared conformance fixtures. Include root and array values, mixed tabs and spaces, blank lines, CRLF, mismatched fences and missing closers. This proposal does not enable the syntax.
