# @delin-lang/delin

A zero-dependency JavaScript parser, serializer, and JSON converter for [Delin](https://delin-lang.github.io/delin/) (`.dln`). The package includes TypeScript declarations, uses ES modules, requires Node.js 22 or later, and targets the Delin 0.1.0 specification ([spec/delin.abnf](../spec/delin.abnf)).

```sh
npm install @delin-lang/delin
```

## Read Delin

```js
import { parse, stringify } from "@delin-lang/delin";

const source = "# Local service\nserver.port:8080\nserver.id:9007199254740993";
const config = parse(source);
console.log(config.server.id); // 9007199254740993n
process.stdout.write(stringify(config));
```

`parse(input, options?)` returns JavaScript values. All three options apply recursively and are also accepted by `fromJson(jsonInput, options?)`.

| Option       | Default    | Behavior                                                                                                                             |
| ------------ | ---------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `intMode`    | `"safe"`   | Return safe integers as `number` and larger magnitudes as `bigint`. Use `"bigint"` for all integers or `"number"` to allow rounding. |
| `floatMode`  | `"number"` | Return floating-point literals as finite `number` values. Use `"decimal"` to return `Decimal` instances instead.                     |
| `objectMode` | `"object"` | Return objects with a null prototype. Use `"map"` for a `Map` that keeps insertion order even for keys such as `"200"`.              |

## Write values and convert JSON

```js
import { Decimal, fromJson, stringify, toJson, toJsonPretty } from "@delin-lang/delin";

const settings = new Map([["z", new Decimal(100)], ["200", 42n]]);
process.stdout.write(stringify(settings)); // z: 100.0 followed by "200": 42
console.log(toJson(settings)); // {"z":100.0,"200":42}

const json = '{"id":18446744073709551615,"ratio":1e2}';
const data = fromJson(json, { intMode: "bigint", floatMode: "decimal", objectMode: "map" });
console.log(toJsonPretty(data));
process.stdout.write(stringify(data));
```

`stringify(value, options?)` writes canonical Delin from plain objects, string-keyed maps, arrays, strings, booleans, `null`, numbers, `bigint` values, and `Decimal` instances. Nonempty object roots omit the outer braces. Pass `{ compact: true }` for single-line output without a trailing newline and with folded single-key object chains. Safe integral numbers and `bigint` values represent integers. Other finite numbers represent floats. Use `new Decimal(value)` to explicitly write a float, including an integral one. Floating-point zero renders as `0.0`.

`toJson(value)` and `toJsonPretty(value)` accept the same `Value` union as `stringify`, return compact or two-space-indented JSON without a final newline, preserve signed 128-bit integer digits and `Decimal` float identity, and throw `RangeError` on non-finite numbers (`NaN`, `Infinity`, `-Infinity`). `fromJson(jsonInput, options?)` parses strict JSON into `ParsedValue`.

Both parsers reject duplicate keys, unpaired surrogates, integers outside the signed 128-bit range, floating-point overflow, and nesting beyond `MAX_DEPTH` (128 containers, including implicit roots and folded prefixes). Parse failures throw `DelinError`, a `SyntaxError` with `kind`, unformatted `reason`, one-based `line` and Unicode scalar `column`, zero-based UTF-16 code-unit `offset` and exclusive `endOffset`, and an optional `previous` location (`{ line, column, offset, endOffset }`) for conflicts. The message underlines the offending text and points to the previous definition for key conflicts.

## Syntax highlighting

```js
import { tokenizeDelin } from "@delin-lang/delin/highlight";

const tokens = tokenizeDelin('server.port: 8080\nquery:\n  \\\\SELECT 1\n');
```

`tokenizeDelin(source)` is a zero-dependency, browser-safe single-pass tokenizer returning lossless `{ text, kind }` runs (`key`, `meta`, `quoted`, `dot`, `prefix`, `raw`, `string`, `escape`, `comment`, `integer`, `float`, `boolean`, `null`, `illegal`, `punct`, or `null` for whitespace). Concatenating every `token.text` reproduces the input verbatim.

For formatting that preserves comments and folded paths, or for command-line usage (`check`, `fmt`, `to-json`, `from-json`), use the standalone `delin-cli` tool or the Rust `delin-edit` crate from the [Delin](https://delin-lang.github.io/delin/) repository.
