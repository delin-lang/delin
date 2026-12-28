package delin

import "strings"

// Comment is a # line comment preserved in a [Document].
type Comment struct {
	// Text is the raw comment text after the leading '#' up to (excluding) the
	// line break. For example, "# hello" stores " hello" and "#" stores "", so
	// emitting '#' + Text reproduces the original comment verbatim.
	Text string
	// Span is the source span covering the comment (including '#'), if parsed.
	Span Span
}

// TriviaKind distinguishes intentional blank lines from # comment lines.
type TriviaKind uint8

const (
	// TriviaBlankLine represents an empty or whitespace-only blank line.
	TriviaBlankLine TriviaKind = iota
	// TriviaComment represents a # line comment.
	TriviaComment
)

// TriviaItem is a single vertical trivia element attached to a CST node.
type TriviaItem struct {
	Kind    TriviaKind
	Comment Comment
}

// StringStyle records whether a string literal was parsed as double-quoted
// ("...") or as a Zig-style \\ raw block string.
type StringStyle uint8

const (
	// StringQuoted denotes an RFC 8259 double-quoted string literal.
	StringQuoted StringStyle = iota
	// StringBlock denotes a Zig-style \\ raw block string literal.
	StringBlock
)

// KeySegment is a single decoded segment within a dotted [KeyPath].
type KeySegment struct {
	// Name is the decoded UTF-8 key string (e.g. "server", "$schema", "a.b", "").
	Name string
	// Span is the source span of this key segment, if parsed from text.
	Span Span
}

// IsValidBareKey reports whether s matches the Delin bare-key grammar
// [A-Za-z_$][A-Za-z0-9_$-]* and can therefore be rendered without quotes.
func IsValidBareKey(s string) bool {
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

// KeyPath is a non-empty key path (key *("." key)) on a [DocEntry].
//
// For example, `"a.b": 1` produces a 1-segment path ["a.b"], whereas `a.b: 1`
// and `"a"."b": 1` produce a 2-segment folded path ["a", "b"].
type KeyPath struct {
	Segments []KeySegment
	Span     Span
}

// DocEntry is a single syntactic `path : value` entry inside a [DocNode] of
// kind [KindObject].
type DocEntry struct {
	// LeadingTrivia holds blank lines and # comments preceding Path.
	LeadingTrivia []TriviaItem
	// Path is the single-segment or dotted key path.
	Path KeyPath
	// PostColonTrivia holds blank lines and # comments appearing around ':'
	// (between Path and Value, both before and after ':') in source order,
	// for example `a # before\n: # after\n  1` or `script: # bash\n  \\...`.
	PostColonTrivia []TriviaItem
	// Value is the syntactic value node.
	Value *DocNode
	// TrailingComment holds a same-line # comment on the closing line of Value
	// (or after a ',' on that same line), if present.
	TrailingComment *Comment
	// Span is the full source span of the entry, if parsed from text.
	Span Span
}

// DocElement is a single syntactic element inside a [DocNode] of kind [KindArray].
type DocElement struct {
	// LeadingTrivia holds blank lines and # comments preceding Value.
	LeadingTrivia []TriviaItem
	// Value is the syntactic value node.
	Value *DocNode
	// TrailingComment holds a same-line # comment on the closing line of Value
	// (or after a ',' on that same line), if present.
	TrailingComment *Comment
	// Span is the source span of the element, if parsed from text.
	Span Span
}

// DocNode is a trivia- and path-folding-preserving syntactic CST node inside a
// [Document].
//
// Which payload fields are populated depends on Kind:
//   - KindNull: no payload
//   - KindBool: Bool
//   - KindInt: Int
//   - KindFloat: Float
//   - KindString: Str, Style
//   - KindArray: Elements, TrailingTrivia
//   - KindObject: Entries, TrailingTrivia
type DocNode struct {
	Kind           Kind
	Bool           bool
	Int            Int128
	Float          Decimal
	Str            string
	Style          StringStyle
	Elements       []DocElement
	Entries        []DocEntry
	TrailingTrivia []TriviaItem
	Span           Span
}

// HasComments reports whether n or any descendant carries at least one # comment.
func (n *DocNode) HasComments() bool {
	if hasComments(n.TrailingTrivia) {
		return true
	}
	for _, entry := range n.Entries {
		if entry.TrailingComment != nil || hasComments(entry.LeadingTrivia) || hasComments(entry.PostColonTrivia) || entry.Value.HasComments() {
			return true
		}
	}
	for _, elem := range n.Elements {
		if elem.TrailingComment != nil || hasComments(elem.LeadingTrivia) || elem.Value.HasComments() {
			return true
		}
	}
	return false
}

// Document pairs a trivia- and path-folding-preserving CST ([DocNode]) with
// its validated, folded semantic [Value].
//
// A Document is immutable: nodes, slices, comments, and Values returned by its
// accessors share its internal storage and must not be modified (call
// Value.Clone for a mutable semantic copy).
//
// Trivia attachment rules match the normative formatter contract:
//   - For implicit root objects (ImplicitRoot() == true), LeadingTrivia() is
//     empty and TrailingComment() is nil; blank lines and comments before each
//     top-level entry attach to DocEntry.LeadingTrivia, and trailing blank lines
//     or comments after the last entry attach to Document.TrailingTrivia().
//   - For explicit root values (ImplicitRoot() == false), LeadingTrivia(),
//     TrailingComment(), and TrailingTrivia() hold trivia around the root node.
type Document struct {
	value           Value
	root            *DocNode
	implicitRoot    bool
	leadingTrivia   []TriviaItem
	trailingComment *Comment
	trailingTrivia  []TriviaItem
}

// DocumentFromValue validates v (valid UTF-8 strings/keys and nesting within
// [MaxDepth], rejecting cyclic container graphs), defensively clones v, and
// builds a comment-free Document.
//
// Non-empty KindObject roots use implicit top-level layout (ImplicitRoot == true);
// empty objects and non-object roots use explicit root layout (ImplicitRoot == false).
func DocumentFromValue(v Value) (*Document, error) {
	if err := v.validate(); err != nil {
		return nil, err
	}
	return documentFor(v.Clone()), nil
}

// Value returns the document's folded semantic Value in O(1) time.
// The returned Value shares internal storage with d and must not be mutated;
// call Clone for a mutable copy.
func (d *Document) Value() Value {
	return d.value
}

// Root returns the syntactic root CST node.
// The returned node shares internal storage with d and must not be mutated.
func (d *Document) Root() *DocNode {
	return d.root
}

// ImplicitRoot reports whether the root object omitted outer { ... } braces.
func (d *Document) ImplicitRoot() bool {
	return d.implicitRoot
}

// LeadingTrivia returns blank lines and # comments before an explicit root value.
func (d *Document) LeadingTrivia() []TriviaItem {
	return d.leadingTrivia
}

// TrailingComment returns any same-line # comment after an explicit root value.
func (d *Document) TrailingComment() *Comment {
	return d.trailingComment
}

// TrailingTrivia returns trailing blank lines and # comments preceding EOF.
func (d *Document) TrailingTrivia() []TriviaItem {
	return d.trailingTrivia
}

// HasComments reports whether any # comment exists anywhere in d.
func (d *Document) HasComments() bool {
	return d.trailingComment != nil || hasComments(d.leadingTrivia) || hasComments(d.trailingTrivia) || d.root.HasComments()
}

// Format renders d into canonical, idempotent Delin bytes while preserving
// comments, intentional blank lines (collapsed to at most one consecutive blank
// line), implicit root layout, string block style, and folded key paths.
//
// Because Document is validated on construction and immutable, Format is
// infallible on valid Documents.
func (d *Document) Format() []byte {
	return renderDocument(d)
}

// String renders d into canonical Delin text.
func (d *Document) String() string {
	return string(d.Format())
}

// ToJSON encodes d's semantic value into compact single-line RFC 8259 JSON.
func (d *Document) ToJSON() ([]byte, error) {
	return d.value.ToJSON()
}

// ToJSONIndent encodes d's semantic value into pretty-printed RFC 8259 JSON
// using prefix and indent, matching encoding/json.MarshalIndent.
func (d *Document) ToJSONIndent(prefix, indent string) ([]byte, error) {
	return d.value.ToJSONIndent(prefix, indent)
}

// MarshalJSON implements encoding/json.Marshaler with a value receiver so both
// Document and *Document encode their semantic value as compact RFC 8259 JSON.
func (d Document) MarshalJSON() ([]byte, error) {
	return d.ToJSON()
}

// UnmarshalJSON implements encoding/json.Unmarshaler using strict Delin JSON
// validation, replacing *d with a comment-free Document built from the parsed
// value.
func (d *Document) UnmarshalJSON(data []byte) error {
	v, err := ParseJSON(data)
	if err != nil {
		return err
	}
	*d = *documentFor(v)
	return nil
}

func hasComments(items []TriviaItem) bool {
	for _, item := range items {
		if item.Kind == TriviaComment {
			return true
		}
	}
	return false
}

// The caller supplies a validated value that can be shared with the document.
func documentFor(v Value) *Document {
	return &Document{value: v, root: nodeFor(v), implicitRoot: v.obj.Len() > 0}
}

func nodeFor(v Value) *DocNode {
	n := &DocNode{Kind: v.kind}
	switch v.kind {
	case KindBool:
		n.Bool, _ = v.AsBool()
	case KindInt:
		n.Int = v.num
	case KindFloat:
		n.Float, _ = v.AsDecimal()
	case KindString:
		n.Str = v.str
		if canBlock(v.str, StringQuoted) {
			n.Style = StringBlock
		}
	case KindArray:
		n.Elements = make([]DocElement, len(v.arr))
		for i, child := range v.arr {
			n.Elements[i].Value = nodeFor(child)
		}
	case KindObject:
		n.Entries = make([]DocEntry, len(v.obj.entries))
		for i, entry := range v.obj.entries {
			n.Entries[i] = DocEntry{Path: KeyPath{Segments: []KeySegment{{Name: entry.Key}}}, Value: nodeFor(entry.Value)}
		}
	}
	return n
}

func canBlock(s string, style StringStyle) bool {
	if style != StringBlock && !strings.Contains(s, "\n") {
		return false
	}
	for _, r := range s {
		if r != '\n' && !isLineChar(r) {
			return false
		}
	}
	return true
}
