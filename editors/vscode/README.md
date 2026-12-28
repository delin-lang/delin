# Delin Syntax Highlighter

TextMate grammar (`source.delin`) and language configuration for **Delin** (`.dln`), supporting VS Code, Cursor, Antigravity, and any Shiki-compatible renderer.

## Features

- **Key paths and dotted folding**: Distinguishes bare keys, `$`-prefixed meta keys (`$schema`, `$defs`, `$ref`), quoted keys (`"http.status"`), and unquoted path-folding dots (`server.http`).
- **Zig-style `\\` raw block strings**: Highlights leading `\\` markers and raw content greedily to end of line without escape processing or `#` comment interference, while flagging illegal mid-line `\\`.
- **RFC 8259 values and escapes**: Highlights double-quoted strings, valid `\uXXXX` and JSON escapes, invalid escape sequences, integers, floats, booleans, `null`, and `#` line comments.
- **Editor ergonomics**: Configures `#` line comments, `{}` and `[]` bracket matching and folding, quote auto-closing, Delin word selection, Enter auto-continuation on `\\` raw block lines, and commands (`Delin: Toggle \\ Block String` and `Delin: Paste as \\ Block String`) in both VS Code Desktop and VS Code Web.

## Local Installation (VS Code / Cursor / Antigravity)

Symlink or copy this directory into your editor extensions folder, or launch with `--extensionDevelopmentPath`:

```sh
code --extensionDevelopmentPath="$(pwd)/editors/vscode"
```

## Using with Shiki

Load [syntaxes/delin.tmLanguage.json](syntaxes/delin.tmLanguage.json) directly as a custom TextMate language in Shiki:

```js
import { readFileSync } from "node:fs";
import { createHighlighter } from "shiki";

const delinGrammar = JSON.parse(
  readFileSync("editors/vscode/syntaxes/delin.tmLanguage.json", "utf8"),
);

const highlighter = await createHighlighter({
  themes: ["github-dark"],
  langs: [{ ...delinGrammar, name: "delin", aliases: ["dln"] }],
});
```

## Verification

Run the zero-dependency Node test suite from `editors/vscode`:

```sh
node --test tests/*.test.mjs
```
