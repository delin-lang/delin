# Proposal: a human-oriented Delin syntax profile

**Request for comments, not implemented.** This is a possible future language version, not a description of [Delin 0.1.0](../delin.abnf). The sections can be reviewed separately. In particular, [pipe-fenced raw strings](pipe-fenced-strings.md) do not require adopting the breaking changes below.

## One document, one data tree

```text
# schema: ./gateway.schema.json
name: API Gateway
enabled: #true
server.http {
  host: 0.0.0.0
  port: 8080
  timeout: 30s
}
server.tls.enabled: #false
routes[] {
  path: /api
  methods: [GET, POST]
  upstream: https://api.example.com:8443/v1
}
routes[] {
  path: /admin
  allow: [
    10.0.0.0/8
    172.16.0.0/12
  ]
}
/- routes[] { path: /debug }
healthcheck: |sql
  SELECT 1
|
```

The result needs no domain-specific mapping:

```json
{
  "name": "API Gateway",
  "enabled": true,
  "server": {
    "http": {"host": "0.0.0.0", "port": 8080, "timeout": "30s"},
    "tls": {"enabled": false}
  },
  "routes": [
    {"path": "/api", "methods": ["GET", "POST"], "upstream": "https://api.example.com:8443/v1"},
    {"path": "/admin", "allow": ["10.0.0.0/8", "172.16.0.0/12"]}
  ],
  "healthcheck": "SELECT 1"
}
```

Keep static data, explicit containers, arbitrary roots, bounded nesting, linear parsing and zero external I/O. Do not introduce positional arguments, variables, interpolation, imports, overrides or inferred dates and units. Borrow syntax from [D2](https://d2lang.com/tour/strings/) and [KDL](https://kdl.dev/), not their diagram or node models.

## Additions that can be evaluated independently

### Object blocks and repeated array elements

`server.http { port: 80 }` is shorthand for `server.http: { port: 80 }`. Keep the colon form for existing documents. `routes[] { ... }` contributes one object to an array at `routes`, even if it occurs only once. Repeated contributions preserve source order and each element has its own lexical scope. Nested contributions work the same way:

```text
containers[] {
  name: "api"
  ports[] { containerPort: 8080 }
  ports[] { containerPort: 9090 }
}
```

Use `routes: []` for an empty array. Do not mix a whole-array assignment and contributions at the same path, traverse an array with a dotted key, or infer an array from duplicate object keys. `[]` is a suffix on the final path segment, not an index or a cursor. `routes: [{...}, {...}]` remains available.

### Separators

Use the same separator rule in objects and arrays: require a comma between entries on the same line; allow a line break instead between complete entries. Accept trailing commas and line breaks, but not missing elements such as `[1,,2]`. A standalone CR is whitespace, not a line break. `[1 2]` is an error, not two numbers. When bare phrases are enabled, `[New York, Paris]` has two strings, not three.

### Structural comments

A `/-` prefix at an entry boundary disables the next complete member or array element, including its children. Parse its syntax and enforce resource limits, but omit it before path conflict checks, array construction and schema validation. Separators still delimit entries: `[1, /- 2, 3]` yields `[1, 3]`. Disabling the only `routes[]` contribution omits the key rather than creating an empty array. A dangling marker is an error. This is not a text comment inside strings.

### Raw strings

Use `'C:\Users\alice'` for a single-line literal. Backslashes have no special meaning; double an apostrophe as in `'it''s'`. Keep JSON double-quoted escapes and Delin's `\\` lines. For pasting longer snippets, see the [fenced block proposal](pipe-fenced-strings.md) for tags, exact indentation, delimiter collisions and newline handling.

## Changes requiring an explicit version decision

### Bare values and marked literals

Keep bare keys restricted to the existing identifier grammar. Quoted path segments still protect dots: `"http.status": ok` defines one key. In value position, dots and colons are ordinary text, so `server.http.host: api.example.com` needs no quotes on the right.

Read a bare value to the next comma, line break, closing bracket or brace, comment or end of input. Trim surrounding horizontal whitespace and preserve internal spaces. Reject opening braces or brackets, quotes, backslashes and embedded `#` in bare text. Reserve a leading pipe for fences and a leading `/-` for structural comments. Quote URLs containing fragments, text with commas or ambiguous punctuation. Do not concatenate quoted and unquoted tokens.

- `#true`, `#false` and `#null` are typed values. `true`, `false`, `null`, `on` and `yes` are strings. A comment starts with `#` followed by whitespace or end of line. Unknown markers such as `#unknown` are errors, not comments.
- `API Gateway`, `30s`, `512Mi`, `192.168.1.1`, `v1.2.3`, `2026-01-01` and `https://example.com:8443` are strings. No schema changes their parse result.
- Recognize numbers by full-token match. Reject a numeric first word followed by more words, and reserve malformed numeric spellings such as `01`, `1e+` and `1__000` for diagnostics. Quote them to force strings. The exact numeric candidate grammar needs agreement before implementation, especially around versions and units.
- At the root, prefer an implicit object when a valid key path is followed by `:`, `{` or `[] {`. Otherwise read one value. Quote ambiguous root strings such as `"https://example.com"`. Do not guess a language version from the input.

**Compatibility cost:** this gives up the strict JSON syntax superset. For example, `{"enabled":true}` would silently change type and `#note` would no longer be a comment. Require explicit opt-in outside the document, keep the current parser as the default, and migrate by parsing the old format or JSON first and rendering the resulting values. If JSON syntax compatibility is non-negotiable, retain `true`, `false`, `null` as reserved tokens and keep today's `#` comments instead.

### Order-independent dotted paths

Allow one explicit object declaration per path alongside disjoint dotted descendants, regardless of order. Both examples below produce the same object:

```text
server { host: localhost }
server.port: 8080
```

```text
server.port: 8080
server { host: localhost }
```

Track explicit declarations separately from implicit prefixes. Reject two explicit blocks at the same path, repeated leaves even with equal values, and scalar/container collisions in either order. Never use last-write-wins. This deliberately relaxes `ReopenedExplicitObject` and needs its own compatibility review.

### Exact numbers

Allow `_` only between decimal digits, including in fractions and exponents. Keep decimal notation and the integer versus decimal distinction. Consider preserving arbitrary-precision integers and finite decimal literals rather than rounding through `f64`. A parser can retain validated digits and an exponent without expanding powers of ten. Converting to a bounded host number should report overflow or precision loss unless rounding is requested. JSON output removes separators and preserves the numeric value; downstream JSON libraries may still round it.

This changes public value types and the conformance oracle. Decide literal length and exponent limits before adoption. It can ship separately from digit separators.

## Tooling and rollout

- Treat a leading `# schema: ./gateway.schema.json` comment as optional editor metadata. It is not a data key. Parsing never loads a schema; validation is a separate, explicit operation. No automatic network access.
- Separate semantic parsing, lossless edits and formatting. A targeted edit should preserve unrelated comments, disabled entries, spelling and line endings. Formatting must be idempotent and preserve the parsed value, including string types. Use four spaces per indentation level, omit colons on object blocks, and prefer commas inline and line breaks in expanded containers. Only remove quotes when reparsing yields the identical string. Preserve path grouping, array order, fence tags and disabled syntax.
- Review block syntax, separators, raw strings and structural comments independently from the breaking profile. Before enabling any syntax, update the normative ABNF and semantic constraints, shared valid and invalid fixtures, all four language implementations, formatter, editor grammars, documentation and relevant changelogs together.

The first decision is whether Delin wants a separate human-oriented profile at all. If not, the additive sections remain useful without changing how existing JSON inputs are read.
