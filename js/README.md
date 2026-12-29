# @delin-lang/delin

A zero-dependency JavaScript parser, formatter, and JSON converter for [Delin](https://delin-lang.github.io/delin/) (`.dln`). The package includes TypeScript declarations and a command-line tool. It uses ES modules and requires Node.js 22 or later.

```sh
npm install @delin-lang/delin
```

## Read and format Delin

```js
import { format, parse, parseDocument, toJson } from "@delin-lang/delin";

const source = "# Local service\nserver.port:8080\nserver.id:9007199254740993";
const config = parse(source);
console.log(config.server.id); // 9007199254740993n

const doc = parseDocument(source);
console.log(toJson(doc)); // {"server":{"port":8080,"id":9007199254740993}}
process.stdout.write(format(doc));
```

```dln
# Local service
server.port: 8080
server.id: 9007199254740993
```

`parse(input, options?)` returns JavaScript values. Both options apply recursively.

| Option       | Default    | Behavior                                                                                                                              |
| ------------ | ---------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `intMode`    | `"safe"`   | Return safe integers as `number` and larger magnitudes as `bigint`. Use `"bigint"` for all integers or `"number"` to allow rounding.  |
| `objectMode` | `"object"` | Return objects with a null prototype. Use `"map"` for a `Map` that keeps insertion order even for keys such as `"200"`.               |

Floating-point literals become finite JavaScript numbers. Use `parseDocument(input)` to retain the distinction between `100` and `100.0`, the order of all keys, folded paths, comments, and raw string style. Pass the resulting `Document` to `format`, `toJson`, or `toJsonPretty`.

`format(input)` (also `formatStr`) accepts Delin text or a document. It uses two-space indentation, measures inline layouts in Unicode scalars, and collapses consecutive blank lines to one. Formatting the result again produces the same text.

## Write values and convert JSON

```js
import { Decimal, formatJson, fromJson, stringify, toJsonPretty } from "@delin-lang/delin";

const settings = new Map([["z", new Decimal(100)], ["200", 42n]]);
process.stdout.write(stringify(settings)); // z: 100.0 followed by "200": 42

const json = '{"id":18446744073709551615,"ratio":1e2}';
const doc = fromJson(json);
console.log(toJsonPretty(doc));
process.stdout.write(formatJson(json));
```

`stringify(value)` (also `renderValue`) writes canonical Delin from plain objects, string-keyed maps, arrays, strings, booleans, `null`, and numbers. Nonempty object roots omit the outer braces. Safe integral numbers and `bigint` values represent integers. Other finite numbers represent floats. Use `new Decimal(value)` to explicitly write a float, including an integral one. Floating-point zero renders as `0.0`. Passing a document preserves its layout choices.

`toJson(input)` and `toJsonPretty(input)` accept Delin text or a document and return compact or two-space-indented JSON without a final newline. Both preserve signed 128-bit integer digits. `fromJson(input)` parses strict JSON into a document. `formatJson(input)` converts strict JSON directly to canonical Delin.

Both parsers reject duplicate keys, unpaired surrogates, integers outside the signed 128-bit range, floating-point overflow, and nesting beyond `MAX_DEPTH` (128 containers, including implicit roots and folded prefixes). Parse failures throw `DelinError`, a `SyntaxError` with `kind`, unformatted `reason`, one-based `line` and Unicode scalar `column`, zero-based UTF-16 code-unit `offset` and exclusive `endOffset`, and an optional `previous` location (`{ line, column, offset, endOffset }`) for conflicts. The message underlines the offending text and points to the previous definition for key conflicts.

## Syntax highlighting

```js
import { tokenizeDelin } from "@delin-lang/delin/highlight";

const tokens = tokenizeDelin('server.port: 8080\nquery:\n  \\\\SELECT 1\n');
```

`tokenizeDelin(source)` is a zero-dependency, browser-safe single-pass tokenizer returning lossless `{ text, kind }` runs (`key`, `meta`, `quoted`, `dot`, `prefix`, `raw`, `string`, `escape`, `comment`, `integer`, `float`, `boolean`, `null`, `illegal`, `punct`, or `null` for whitespace). Concatenating every `token.text` reproduces the input verbatim.

## Command-Line Tool

```sh
npx delin check service.dln
npx delin fmt service.dln
npx delin fmt --check service.dln worker.dln
npx delin fmt --write service.dln worker.dln
npx delin to-json --compact service.dln
npx delin from-json service.json
```

Omit the file or pass `-` to read standard input. Use `--` before file names starting with a dash. `fmt` writes to standard output by default. `--check` reports formatting differences and `-w` or `--write` updates named files in place. `to-json` prints indented JSON unless `-c` or `--compact` is set. Use `-h` or `--help` for usage and `-V` or `--version` for the package version.

The tool exits with `0` on success, `1` for invalid input, file errors, or formatting differences in check mode, and `2` for incorrect usage.
