package delin

import (
	"bytes"
	"strconv"
	"strings"
	"unicode/utf8"
)

// Format parses Delin (.dln) bytes and renders them into canonical, idempotent
// Delin bytes while preserving # comments, intentional blank lines (collapsing
// consecutive blank lines to at most one), implicit root layout, \\ block
// strings, and folded dotted key paths.
//
// Formatting any valid Delin document twice produces byte-for-byte identical
// output, and re-parsing the formatted output produces an equal [Value].
func Format(data []byte) ([]byte, error) {
	doc, err := ParseDocument(data)
	if err != nil {
		return nil, err
	}
	return doc.Format(), nil
}

func renderDocument(doc *Document) []byte {
	var out renderer
	if doc.implicitRoot {
		if len(doc.root.Entries) == 0 && len(doc.root.TrailingTrivia) == 0 && !hasComments(doc.trailingTrivia) {
			return []byte{}
		}
		out.entries(doc.root, 0)
	} else {
		out.trivia(doc.leadingTrivia, 0)
		if useBlock(doc.root, doc.trailingComment) {
			out.block(doc.root.Str, 0)
		} else {
			out.node(doc.root, 0, 0)
			out.comment(doc.trailingComment)
			out.WriteByte('\n')
		}
	}
	out.trivia(doc.trailingTrivia, 0)
	return out.Bytes()
}

func renderValue(v Value) ([]byte, error) {
	if err := v.validate(); err != nil {
		return nil, err
	}
	return renderDocument(documentFor(v)), nil
}

const maxInlineWidth = 80

type renderer struct{ bytes.Buffer }

func (out *renderer) spaces(n int) {
	out.WriteString(strings.Repeat(" ", n))
}

func (out *renderer) trivia(items []TriviaItem, indent int) {
	blank := false
	for _, item := range items {
		if item.Kind == TriviaBlankLine {
			if !blank {
				out.WriteByte('\n')
			}
			blank = true
			continue
		}
		out.spaces(indent)
		out.WriteByte('#')
		out.WriteString(strings.ReplaceAll(item.Comment.Text, "\r", " "))
		out.WriteByte('\n')
		blank = false
	}
}

func (out *renderer) comment(c *Comment) {
	if c != nil {
		out.WriteString(" #")
		out.WriteString(strings.ReplaceAll(c.Text, "\r", " "))
	}
}

func (out *renderer) path(path KeyPath) {
	for i, seg := range path.Segments {
		if i > 0 {
			out.WriteByte('.')
		}
		if IsValidBareKey(seg.Name) {
			out.WriteString(seg.Name)
		} else {
			writeQuoted(&out.Buffer, seg.Name)
		}
	}
}

func useBlock(n *DocNode, comment *Comment) bool {
	return n.Kind == KindString && comment == nil && canBlock(n.Str, n.Style)
}

func (out *renderer) block(s string, indent int) {
	for line := range strings.SplitSeq(s, "\n") {
		out.spaces(indent)
		out.WriteString("\\\\")
		out.WriteString(line)
		out.WriteByte('\n')
	}
}

func (out *renderer) entries(n *DocNode, indent int) {
	for _, e := range n.Entries {
		out.trivia(e.LeadingTrivia, indent)
		out.spaces(indent)
		start := out.Len()
		out.path(e.Path)
		out.WriteByte(':')
		trivia := e.PostColonTrivia
		block := useBlock(e.Value, e.TrailingComment)
		if len(trivia) > 0 || block {
			if len(trivia) > 0 && trivia[0].Kind == TriviaComment {
				out.comment(&trivia[0].Comment)
				trivia = trivia[1:]
			}
			out.WriteByte('\n')
			out.trivia(trivia, indent+2)
			if block {
				out.block(e.Value.Str, indent+2)
				continue
			}
			out.spaces(indent + 2)
			out.node(e.Value, indent+2, indent+2)
		} else {
			out.WriteByte(' ')
			prefix := indent + utf8.RuneCount(out.Bytes()[start:])
			out.node(e.Value, indent, prefix)
		}
		out.comment(e.TrailingComment)
		out.WriteByte('\n')
	}
	out.trivia(n.TrailingTrivia, indent)
}

func (out *renderer) leaf(n *DocNode) bool {
	switch n.Kind {
	case KindNull:
		out.WriteString("null")
	case KindBool:
		out.WriteString(strconv.FormatBool(n.Bool))
	case KindInt:
		out.WriteString(n.Int.String())
	case KindFloat:
		out.WriteString(n.Float.String())
	case KindString:
		writeQuoted(&out.Buffer, n.Str)
	case KindObject:
		if len(n.Entries) > 0 || len(n.TrailingTrivia) > 0 {
			return false
		}
		out.WriteString("{}")
	case KindArray:
		if len(n.Elements) > 0 || len(n.TrailingTrivia) > 0 {
			return false
		}
		out.WriteString("[]")
	}
	return true
}

// Try a single line in a separate buffer so a failed layout leaves no
// partial output. Only the outermost object's width needs to be checked.
func inline(n *DocNode, prefix int) []byte {
	var line renderer
	if !line.flat(n, true) || prefix+utf8.RuneCount(line.Bytes()) > maxInlineWidth {
		return nil
	}
	return line.Bytes()
}

func (out *renderer) flat(n *DocNode, allowObject bool) bool {
	if len(n.TrailingTrivia) > 0 {
		return false
	}
	if n.Kind == KindArray {
		out.WriteByte('[')
		for i, elem := range n.Elements {
			if len(elem.LeadingTrivia) > 0 || elem.TrailingComment != nil || useBlock(elem.Value, nil) {
				return false
			}
			if i > 0 {
				out.WriteString(", ")
			}
			if !out.leaf(elem.Value) {
				return false
			}
		}
		out.WriteByte(']')
		return true
	}
	out.WriteString("{ ")
	for i, e := range n.Entries {
		if len(e.LeadingTrivia) > 0 || len(e.PostColonTrivia) > 0 || e.TrailingComment != nil || useBlock(e.Value, nil) {
			return false
		}
		if i > 0 {
			out.WriteString(", ")
		}
		out.path(e.Path)
		out.WriteString(": ")
		if out.leaf(e.Value) {
			continue
		}
		if e.Value.Kind == KindObject && !allowObject {
			return false
		}
		if !out.flat(e.Value, false) {
			return false
		}
	}
	out.WriteString(" }")
	return true
}

func (out *renderer) node(n *DocNode, indent, prefix int) {
	if out.leaf(n) {
		return
	}
	if line := inline(n, prefix); line != nil {
		out.Write(line)
		return
	}
	if n.Kind == KindObject {
		out.WriteString("{\n")
		out.entries(n, indent+2)
		out.spaces(indent)
		out.WriteByte('}')
		return
	}
	out.array(n, indent)
}

func hug(n *DocNode, elementIndent int) bool {
	if len(n.TrailingTrivia) > 0 {
		return false
	}
	for _, elem := range n.Elements {
		if len(elem.LeadingTrivia) > 0 || elem.TrailingComment != nil || elem.Value.Kind != KindObject || len(elem.Value.Entries) == 0 || inline(elem.Value, elementIndent) != nil {
			return false
		}
	}
	return true
}

func (out *renderer) array(n *DocNode, indent int) {
	childIndent := indent + 2
	if hug(n, childIndent) {
		out.WriteString("[{")
		for i, elem := range n.Elements {
			if i > 0 {
				out.WriteString("}, {")
			}
			out.WriteByte('\n')
			out.entries(elem.Value, childIndent)
			out.spaces(indent)
		}
		out.WriteString("}]")
		return
	}
	out.WriteString("[\n")
	for i, elem := range n.Elements {
		out.trivia(elem.LeadingTrivia, childIndent)
		if useBlock(elem.Value, elem.TrailingComment) {
			out.block(elem.Value.Str, childIndent)
			if i+1 < len(n.Elements) {
				out.spaces(childIndent)
				out.WriteString(",\n")
			}
		} else {
			out.spaces(childIndent)
			out.node(elem.Value, childIndent, childIndent)
			out.WriteByte(',')
			out.comment(elem.TrailingComment)
			out.WriteByte('\n')
		}
	}
	out.trivia(n.TrailingTrivia, childIndent)
	out.spaces(indent)
	out.WriteByte(']')
}
