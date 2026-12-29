package main

import (
	"io"
	"log"
	"os"
	"unicode/utf8"

	"github.com/delin-lang/delin/go/delin"
)

func main() {
	log.SetFlags(0)
	if len(os.Args) != 2 {
		log.Fatal("expected to-json, fmt or from-json")
	}
	src, err := io.ReadAll(os.Stdin)
	if err != nil {
		log.Fatal(err)
	}
	if !utf8.Valid(src) {
		log.Fatal("invalid UTF-8")
	}
	var out []byte
	switch os.Args[1] {
	case "to-json":
		out, err = delin.ToJSON(src)
		out = append(out, '\n')
	case "fmt":
		out, err = delin.Format(src)
	case "from-json":
		out, err = delin.FromJSON(src)
	default:
		log.Fatal("unknown operation")
	}
	if err != nil {
		log.Fatal(err)
	}
	if _, err := os.Stdout.Write(out); err != nil {
		log.Fatal(err)
	}
}
