# Delin for Go

Zero-dependency Go library (`github.com/delin-lang/delin/go/delin`) and command-line tool (`github.com/delin-lang/delin/go/cmd/delin`) for [Delin](https://delin-lang.github.io/delin/) (`.dln`). Built exclusively on the Go standard library (Go 1.24+).

```sh
go get github.com/delin-lang/delin/go@latest
```

## Struct Encoding and Decoding

`Marshal`, `Unmarshal`, `MarshalValue`, and `UnmarshalValue` map between Go types and Delin values. Struct fields honor `delin:"..."` tags with automatic fallback to `json:"..."` tags (`"-"`, `"-,"`, `"name"`, `",omitempty"`, `",omitzero"`, `",string"`), embedded struct promotion, and exact case-sensitive key matching.

```go
package main

import (
	"fmt"

	"github.com/delin-lang/delin/go/delin"
)

type ServerConfig struct {
	Host string `delin:"host"`
	Port int    `delin:"port"`
}

func main() {
	var cfg ServerConfig
	if err := delin.Unmarshal([]byte("host: \"localhost\"\nport: 8080\n"), &cfg); err != nil {
		panic(err)
	}
	out, err := delin.Marshal(cfg)
	if err != nil {
		panic(err)
	}
	fmt.Print(string(out))
}
```

Custom types can implement `delin.Marshaler` (`MarshalDelin() (Value, error)`), `delin.Unmarshaler` (`UnmarshalDelin(Value) error`), `encoding.TextMarshaler`, or `encoding.TextUnmarshaler`. Map keys require string underlying kind or `encoding.TextMarshaler` and are sorted lexicographically. Decoding into `any` yields `nil`, `bool`, `int64` (falling back to `Int128` outside `int64` range), `float64`, `string`, `[]any`, or `map[string]any`.

## Semantic Values, Documents, and JSON

- **`Parse` and `Value`**: `Parse` decodes `.dln` bytes into a `Value` distinguishing exact signed 128-bit integers (`Int128`, covering `int64` and `uint64` losslessly) from finite IEEE 754 `float64` values (`Decimal`), preserving key order in `*Object`.
- **`ParseDocument`, `Document`, and `Format`**: `ParseDocument` builds an immutable `*Document` preserving `#` comments, intentional blank lines (collapsing consecutive blank lines to one), `\\` block string style, `ImplicitRoot`, and folded `KeyPath`s. `Format` and `Document.Format` emit canonical, idempotent `.dln` bytes.
- **RFC 8259 JSON conversion**: `ToJSON`, `ToJSONIndent`, `ParseJSON`, and `FromJSON` provide strict RFC 8259 JSON roundtripping with unique-key validation, surrogate-pair checking, `Int128`/`Decimal` bounds, and `MaxDepth` (128) enforcement.
- **Structured diagnostics**: Failures return `*delin.Error` with `Kind` matching `errors.Is` targets (such as `ErrDuplicateKey`, `ErrPathConflict`, `ErrReopenedExplicitObject`, `ErrDepthLimitExceeded`, `ErrInvalidUTF8`), `Span`, `Previous` span for conflicts, and single-line caret snippets.

## Command-Line Tool (`cmd/delin`)

Install or run `delin` from the Go module:

```sh
go run github.com/delin-lang/delin/go/cmd/delin@latest check service.dln
go run github.com/delin-lang/delin/go/cmd/delin@latest fmt service.dln
go run github.com/delin-lang/delin/go/cmd/delin@latest fmt --check service.dln worker.dln
go run github.com/delin-lang/delin/go/cmd/delin@latest fmt --write service.dln worker.dln
go run github.com/delin-lang/delin/go/cmd/delin@latest to-json --compact service.dln
go run github.com/delin-lang/delin/go/cmd/delin@latest from-json service.json
```

Omit `FILE` or pass `-` to read standard input (except `fmt --write`, which requires file paths). Use `--` to end option parsing, `-h`/`--help` for usage, and `-V`/`--version` for version output. The command-line tool exits with `0` on success, `1` on parse/validation/formatting-check/IO errors, and `2` on invalid usage.
