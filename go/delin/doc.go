// Package delin implements a zero-dependency parser, canonical formatter,
// JSON converter, and Go struct encoder/decoder for Delin (.dln).
//
// Delin is a line- and lexical-block-delimited, human-friendly static data
// notation that is a 100% strict syntactic superset of RFC 8259 JSON, paired
// with deterministic semantic validation:
//   - Unique member names per lexical scope (rejecting duplicate keys,
//     scalar/object path conflicts, and reopened explicit objects).
//   - Valid UTF-8 input without a byte-order mark, and valid Unicode scalar
//     values in string escapes (paired UTF-16 surrogates only).
//   - Lossless signed 128-bit integers ([Int128], covering all int64 and uint64
//     values) distinct from finite IEEE 754 float64 values ([Decimal]).
//   - Bounded container and folded-path nesting depth ([MaxDepth] = 128).
//
// # Choosing an API
//
//   - For typed Go configuration structs and maps, use [Unmarshal] and
//     [Marshal] (supporting `delin:"..."` struct tags with automatic fallback
//     to `json:"..."` tags).
//   - For lossless dynamic inspection or manipulation of parsed data, use
//     [Parse] to obtain a semantic [Value] (and [UnmarshalValue] / [MarshalValue]
//     to bridge between [Value] and Go types).
//   - For comment-, blank-line-, and path-folding-preserving formatting or
//     tooling, use [ParseDocument] and [Format].
//   - For RFC 8259 JSON interoperability, use [ToJSON], [ToJSONIndent],
//     [ParseJSON], and [FromJSON].
//
// See spec/delin.abnf in the repository root for the normative RFC 5234 formal
// grammar.
package delin
