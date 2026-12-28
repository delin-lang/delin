// Command delin is the zero-dependency command-line tool for Delin (.dln).
//
// Supported commands:
//   - delin check [FILE...]
//   - delin fmt [FILE]
//   - delin fmt --check [FILE...]
//   - delin fmt -w | --write FILE...
//   - delin to-json [-c | --compact] [FILE]
//   - delin from-json [FILE]
//   - delin -h | --help
//   - delin -V | --version
package main

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"os"
	"slices"
	"strings"
	"syscall"
	"unicode/utf8"

	"github.com/delin-lang/delin/go/delin"
)

const version = "0.1.0"

const usage = `Usage:
  delin check [FILE...]
  delin fmt [FILE]
  delin fmt --check [FILE...]
  delin fmt -w | --write FILE...
  delin to-json [-c | --compact] [FILE]
  delin from-json [FILE]
  delin -h | --help
  delin -V | --version

Omit FILE or use - to read stdin, except for fmt --write, which requires file paths.
Use -- to end option parsing.
fmt writes to stdout by default. Use --check to verify formatting
or --write to update files in place.`

type commandKind uint8

const (
	cmdCheck commandKind = iota
	cmdFmt
	cmdToJSON
	cmdFromJSON
	cmdHelp
	cmdVersion
)

type command struct {
	kind    commandKind
	files   []string
	check   bool
	write   bool
	compact bool
}

func parseArgs(args []string) (command, error) {
	if len(args) == 0 {
		return command{}, errors.New("missing command (see --help)")
	}
	var cmd command
	name := args[0]
	switch name {
	case "-h", "--help":
		return command{kind: cmdHelp}, nil
	case "-V", "--version":
		return command{kind: cmdVersion}, nil
	case "check":
		cmd.kind = cmdCheck
	case "fmt":
		cmd.kind = cmdFmt
	case "to-json":
		cmd.kind = cmdToJSON
	case "from-json":
		cmd.kind = cmdFromJSON
	default:
		return command{}, fmt.Errorf("unknown command: %s", name)
	}
	for i, arg := range args[1:] {
		if arg == "--" {
			cmd.files = append(cmd.files, args[i+2:]...)
			break
		}
		switch {
		case arg == "-h" || arg == "--help":
			return command{kind: cmdHelp}, nil
		case cmd.kind == cmdFmt && arg == "--check":
			cmd.check = true
		case cmd.kind == cmdFmt && (arg == "-w" || arg == "--write"):
			cmd.write = true
		case cmd.kind == cmdToJSON && (arg == "-c" || arg == "--compact"):
			cmd.compact = true
		case arg != "-" && strings.HasPrefix(arg, "-"):
			return command{}, fmt.Errorf("%s: unknown option %s", name, arg)
		default:
			cmd.files = append(cmd.files, arg)
		}
	}
	switch cmd.kind {
	case cmdFmt:
		if cmd.check && cmd.write {
			return command{}, errors.New("fmt: --check and --write cannot be combined")
		}
		if cmd.write && (len(cmd.files) == 0 || slices.Contains(cmd.files, "-")) {
			return command{}, errors.New("fmt --write requires file paths and does not accept stdin")
		}
		if !cmd.check && !cmd.write && len(cmd.files) > 1 {
			return command{}, errors.New("fmt accepts at most one file without --check or --write")
		}
	case cmdToJSON, cmdFromJSON:
		if len(cmd.files) > 1 {
			return command{}, fmt.Errorf("%s accepts at most one file", name)
		}
	}
	return cmd, nil
}

func run(args []string) int {
	cmd, err := parseArgs(args)
	if err != nil {
		fmt.Fprintln(os.Stderr, "delin:", err)
		return 2
	}
	if cmd.kind == cmdHelp || cmd.kind == cmdVersion {
		if cmd.kind == cmdHelp {
			_, err = fmt.Println(usage)
		} else {
			_, err = fmt.Println("delin", version)
		}
		if err != nil {
			fmt.Fprintln(os.Stderr, "delin:", err)
			return 1
		}
		return 0
	}
	if len(cmd.files) == 0 {
		cmd.files = []string{"-"}
	}
	status := 0
	for _, path := range cmd.files {
		label := path
		var src []byte
		if path == "-" {
			label = "<stdin>"
			src, err = io.ReadAll(os.Stdin)
		} else {
			src, err = os.ReadFile(path)
		}
		if err == nil {
			err = cmd.process(path, src)
		}
		if err != nil {
			if e, ok := err.(*os.PathError); ok {
				err = e.Err
				if code, ok := err.(syscall.Errno); ok {
					msg := code.Error()
					err = fmt.Errorf("%s%s (os error %d)", strings.ToUpper(msg[:1]), msg[1:], code)
				}
			}
			fmt.Fprintf(os.Stderr, "%s: %v\n", label, err)
			status = 1
		}
	}
	return status
}

func (cmd command) process(path string, src []byte) error {
	if !utf8.Valid(src) {
		return errors.New("stream did not contain valid UTF-8")
	}
	var out []byte
	var err error
	switch cmd.kind {
	case cmdCheck:
		_, err = delin.Parse(src)
		return err
	case cmdFmt:
		out, err = delin.Format(src)
		if err != nil {
			return err
		}
		if cmd.check || cmd.write {
			if bytes.Equal(out, src) {
				return nil
			}
			if cmd.check {
				return errors.New("not formatted")
			}
			return os.WriteFile(path, out, 0o644)
		}
	case cmdToJSON:
		if cmd.compact {
			out, err = delin.ToJSON(src)
		} else {
			out, err = delin.ToJSONIndent(src, "", "  ")
		}
	case cmdFromJSON:
		out, err = delin.FromJSON(src)
	}
	if err != nil {
		return err
	}
	if cmd.kind != cmdFmt && (len(out) == 0 || out[len(out)-1] != '\n') {
		out = append(out, '\n')
	}
	_, err = os.Stdout.Write(out)
	return err
}

func main() {
	os.Exit(run(os.Args[1:]))
}
