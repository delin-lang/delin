package delin

import (
	"bytes"
	"strconv"
	"strings"
	"unicode/utf8"
)

func renderValue(v Value) []byte {
	var out renderer
	if v.kind == KindObject && v.obj.Len() > 0 {
		out.entries(v.obj, 0)
	} else if v.kind == KindString && canBlock(v.str) {
		out.block(v.str, 0)
	} else {
		out.node(v, 0, 0)
		out.WriteByte('\n')
	}
	return out.Bytes()
}

func renderValueCompact(v Value) []byte {
	var out renderer
	out.compact(v, true)
	return out.Bytes()
}

func (out *renderer) compact(v Value, root bool) {
	if out.leaf(v) {
		return
	}
	if v.kind == KindArray {
		out.WriteByte('[')
		for i, child := range v.arr {
			if i > 0 {
				out.WriteByte(',')
			}
			out.compact(child, false)
		}
		out.WriteByte(']')
		return
	}
	if !root {
		out.WriteByte('{')
	}
	for i, entry := range v.obj.entries {
		if i > 0 {
			out.WriteByte(',')
		}
		out.key(entry.Key)
		child := entry.Value
		for child.kind == KindObject && child.obj.Len() == 1 {
			next := child.obj.entries[0]
			out.WriteByte('.')
			out.key(next.Key)
			child = next.Value
		}
		out.WriteByte(':')
		out.compact(child, false)
	}
	if !root {
		out.WriteByte('}')
	}
}

const maxInlineWidth = 80

type renderer struct{ bytes.Buffer }

func (out *renderer) spaces(n int) {
	out.WriteString(strings.Repeat(" ", n))
}

func isValidBareKey(s string) bool {
	if s == "" || !isKeyStart(rune(s[0])) {
		return false
	}
	for _, r := range s[1:] {
		if !isKeyChar(r) {
			return false
		}
	}
	return true
}

func (out *renderer) key(key string) {
	if isValidBareKey(key) {
		out.WriteString(key)
	} else {
		writeQuoted(&out.Buffer, key)
	}
}

func canBlock(s string) bool {
	if !strings.Contains(s, "\n") {
		return false
	}
	for _, r := range s {
		if r != '\n' && !isLineChar(r) {
			return false
		}
	}
	return true
}

func (out *renderer) block(s string, indent int) {
	for line := range strings.SplitSeq(s, "\n") {
		out.spaces(indent)
		out.WriteString("\\\\")
		out.WriteString(line)
		out.WriteByte('\n')
	}
}

func (out *renderer) entries(obj *Object, indent int) {
	for _, e := range obj.entries {
		out.spaces(indent)
		start := out.Len()
		out.key(e.Key)
		out.WriteByte(':')
		if e.Value.kind == KindString && canBlock(e.Value.str) {
			out.WriteByte('\n')
			out.block(e.Value.str, indent+2)
			continue
		}
		out.WriteByte(' ')
		prefix := indent + utf8.RuneCount(out.Bytes()[start:])
		out.node(e.Value, indent, prefix)
		out.WriteByte('\n')
	}
}

func (out *renderer) leaf(v Value) bool {
	switch v.kind {
	case KindNull:
		out.WriteString("null")
	case KindBool:
		out.WriteString(strconv.FormatBool(v.num.lo != 0))
	case KindInt:
		out.WriteString(v.num.String())
	case KindFloat:
		d, _ := v.AsDecimal()
		out.WriteString(d.String())
	case KindString:
		writeQuoted(&out.Buffer, v.str)
	case KindObject:
		if v.obj.Len() > 0 {
			return false
		}
		out.WriteString("{}")
	case KindArray:
		if len(v.arr) > 0 {
			return false
		}
		out.WriteString("[]")
	}
	return true
}

// Try a single line in a separate buffer so a failed layout leaves no
// partial output. Only the outermost object's width needs to be checked.
func inline(v Value, prefix int) []byte {
	var line renderer
	if !line.flat(v, true) || prefix+utf8.RuneCount(line.Bytes()) > maxInlineWidth {
		return nil
	}
	return line.Bytes()
}

func (out *renderer) flat(v Value, allowObject bool) bool {
	if v.kind == KindArray {
		out.WriteByte('[')
		for i, elem := range v.arr {
			if elem.kind == KindString && canBlock(elem.str) {
				return false
			}
			if i > 0 {
				out.WriteString(", ")
			}
			if !out.leaf(elem) {
				return false
			}
		}
		out.WriteByte(']')
		return true
	}
	out.WriteString("{ ")
	for i, e := range v.obj.entries {
		if e.Value.kind == KindString && canBlock(e.Value.str) {
			return false
		}
		if i > 0 {
			out.WriteString(", ")
		}
		out.key(e.Key)
		out.WriteString(": ")
		if out.leaf(e.Value) {
			continue
		}
		if e.Value.kind == KindObject && !allowObject {
			return false
		}
		if !out.flat(e.Value, false) {
			return false
		}
	}
	out.WriteString(" }")
	return true
}

func (out *renderer) node(v Value, indent, prefix int) {
	if out.leaf(v) {
		return
	}
	if line := inline(v, prefix); line != nil {
		out.Write(line)
		return
	}
	if v.kind == KindObject {
		out.WriteString("{\n")
		out.entries(v.obj, indent+2)
		out.spaces(indent)
		out.WriteByte('}')
		return
	}
	out.array(v, indent)
}

func hug(v Value, elementIndent int) bool {
	for _, elem := range v.arr {
		if elem.kind != KindObject || elem.obj.Len() == 0 || inline(elem, elementIndent) != nil {
			return false
		}
	}
	return true
}

func (out *renderer) array(v Value, indent int) {
	childIndent := indent + 2
	if hug(v, childIndent) {
		out.WriteString("[{")
		for i, elem := range v.arr {
			if i > 0 {
				out.WriteString("}, {")
			}
			out.WriteByte('\n')
			out.entries(elem.obj, childIndent)
			out.spaces(indent)
		}
		out.WriteString("}]")
		return
	}
	out.WriteString("[\n")
	for i, elem := range v.arr {
		if elem.kind == KindString && canBlock(elem.str) {
			out.block(elem.str, childIndent)
			if i+1 < len(v.arr) {
				out.spaces(childIndent)
				out.WriteString(",\n")
			}
		} else {
			out.spaces(childIndent)
			out.node(elem, childIndent, childIndent)
			out.WriteByte(',')
			out.WriteByte('\n')
		}
	}
	out.spaces(indent)
	out.WriteByte(']')
}
