package main

import (
	"bytes"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func TestParseArgs(t *testing.T) {
	cmd, err := parseArgs([]string{"fmt", "--write", "one", "--", "--check"})
	if err != nil || cmd.kind != cmdFmt || !cmd.write || cmd.check || !slices.Equal(cmd.files, []string{"one", "--check"}) {
		t.Fatalf("option terminator: %+v, %v", cmd, err)
	}
	for _, args := range [][]string{
		nil, {"fmt", "--check", "-w", "file"}, {"fmt", "-w", "file", "-"},
		{"fmt", "a", "b"}, {"from-json", "a", "b"}, {"check", "-c"},
	} {
		if _, err := parseArgs(args); err == nil {
			t.Errorf("accepted %q", args)
		}
	}
}

func TestCommandLine(t *testing.T) {
	dir := t.TempDir()
	bin := filepath.Join(dir, "delin.exe")
	if out, err := exec.Command("go", "build", "-o", bin, ".").CombinedOutput(); err != nil {
		t.Fatalf("build: %v\n%s", err, out)
	}
	run := func(args, input string, code int, want, diagnostic string) {
		t.Helper()
		cmd := exec.Command(bin, strings.Fields(args)...)
		cmd.Dir = dir
		cmd.Stdin = strings.NewReader(input)
		var stderr bytes.Buffer
		cmd.Stderr = &stderr
		out, err := cmd.Output()
		if cmd.ProcessState == nil || cmd.ProcessState.ExitCode() != code || string(out) != want ||
			(diagnostic == "" && stderr.Len() != 0) || !strings.HasPrefix(stderr.String(), diagnostic) {
			t.Fatalf("delin %s: %v, stdout %q, stderr %q; want exit %d, stdout %q, stderr prefix %q", args, err, out, stderr.String(), code, want, diagnostic)
		}
	}
	const src = "a:1"
	const formatted = "a: 1\n"
	run("-h", "", 0, usage+"\n", "")
	run("-V", "", 0, "delin "+version+"\n", "")
	run("check -", src, 0, "", "")
	run("check", "a:", 1, "", "<stdin>: ")
	run("fmt -w", "", 2, "", "delin: ")
	run("fmt", src, 0, formatted, "")
	run("to-json", src, 0, "{\n  \"a\": 1\n}\n", "")
	run("to-json -c", src, 0, "{\"a\":1}\n", "")
	run("from-json", "{\"a\":1}", 0, formatted, "")

	path := filepath.Join(dir, "-file")
	if err := os.WriteFile(path, []byte(src), 0600); err != nil {
		t.Fatal(err)
	}
	run("fmt --check -- -file", "", 1, "", "-file: not formatted")
	run("fmt -w -- -file", "", 0, "", "")
	if data, err := os.ReadFile(path); err != nil || string(data) != formatted {
		t.Fatalf("written file = %q, %v", data, err)
	}
	run("fmt --check -- -file", "", 0, "", "")
}
