package delin

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func fixture(t *testing.T, path string) []byte {
	t.Helper()
	data, err := os.ReadFile(path)
	requireNoError(t, err)
	return data
}

func fixtures(t *testing.T, group string) []string {
	t.Helper()
	paths, err := filepath.Glob("../../conformance/" + group + "/*.dln")
	requireNoError(t, err)
	if len(paths) == 0 {
		t.Fatalf("no %s fixtures", group)
	}
	return paths
}

func TestInvalidFixtures(t *testing.T) {
	for _, path := range fixtures(t, "invalid") {
		t.Run(filepath.Base(path), func(t *testing.T) {
			src := fixture(t, path)
			if _, err := Parse(src); err == nil {
				t.Error("Parse accepted invalid input")
			}
			if _, err := ParseDocument(src); err == nil {
				t.Error("ParseDocument accepted invalid input")
			}
			if _, err := Format(src); err == nil {
				t.Error("Format accepted invalid input")
			}
		})
	}
}

func TestValidFixtures(t *testing.T) {
	for _, path := range fixtures(t, "valid") {
		if strings.HasSuffix(path, ".fmt.dln") {
			continue
		}
		base := strings.TrimSuffix(path, ".dln")
		t.Run(filepath.Base(base), func(t *testing.T) {
			src := fixture(t, path)
			doc, err := ParseDocument(src)
			requireNoError(t, err)
			val := doc.Value()
			formatted := doc.Format()
			if want := fixture(t, base+".fmt.dln"); !bytes.Equal(formatted, want) {
				t.Errorf("Format = %q, want %q", formatted, want)
			}
			again, err := Format(formatted)
			requireNoError(t, err)
			if !bytes.Equal(again, formatted) {
				t.Errorf("second format changed output to %q", again)
			}
			parsed, err := Parse(formatted)
			requireNoError(t, err)
			if !parsed.Equal(val) {
				t.Error("formatting changed the value")
			}

			expected := fixture(t, base+".json")
			encoded, err := ToJSON(src)
			requireNoError(t, err)
			for name, data := range map[string][]byte{"fixture": expected, "ToJSON": encoded} {
				got, err := ParseJSON(data)
				if err != nil || !got.Equal(val) {
					t.Errorf("ParseJSON(%s) = %v, %v, want %v", name, got, err, val)
				}
			}
			converted, err := FromJSON(expected)
			requireNoError(t, err)
			got, err := Parse(converted)
			requireNoError(t, err)
			if !got.Equal(val) {
				t.Errorf("FromJSON produced %v, want %v", got, val)
			}
		})
	}
}
