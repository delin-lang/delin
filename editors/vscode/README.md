# Delin for VS Code

Syntax highlighting, live diagnostics, canonical formatting, and language configuration for **Delin** (`.dln`), supporting VS Code Desktop, VS Code Web, Cursor, Antigravity, and any Shiki-compatible renderer. Targets the Delin 0.1.0 specification ([spec/delin.abnf](../../spec/delin.abnf)).

## Features

- **Live diagnostics**: Validates open `.dln` documents with the zero-dependency `delin-wasm` WebAssembly module on open, edit (debounced 150ms per document), and save, reporting syntax, escape, number-range, nesting-depth, duplicate-key, path-conflict, and reopened-object errors with UTF-16 spans and related previous-definition locations.
- **Document formatting**: Formats valid `.dln` documents canonically while preserving `#` comments, intentional blank lines, folded key paths, `\\` block strings, and the document's LF/CRLF line endings without modifying invalid files.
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

## Development and Verification

Build the `delin-wasm` WebAssembly module from the repository root (`cargo build --manifest-path rust/Cargo.toml -p delin-wasm --target wasm32-unknown-unknown --release`), copy `rust/target/wasm32-unknown-unknown/release/delin_wasm.wasm` to `editors/vscode/delin_wasm.wasm` when packaging or sideloading the extension, and run the zero-dependency Node test suite from `editors/vscode`:

```sh
node --test tests/*.test.mjs
```
