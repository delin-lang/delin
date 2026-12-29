package delin

import (
	"fmt"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"
)

// MaxDepth is the maximum container and folded-path nesting depth accepted
// when parsing Delin or strict RFC 8259 JSON documents.
const MaxDepth = 128

// Span describes a half-open source range [Offset, End) in UTF-8 bytes
// together with the 1-based start line and Unicode scalar (rune) column.
//
// LF (\n) and CRLF (\r\n) each advance one line. A standalone CR (\r)
// counts as one column. A zero Span (Line == 0) indicates that no source
// location is attached.
type Span struct {
	// Offset is the 0-based inclusive start UTF-8 byte offset.
	Offset int
	// End is the 0-based exclusive end UTF-8 byte offset.
	End int
	// Line is the 1-based start line number (0 when unset).
	Line int
	// Column is the 1-based start Unicode scalar (rune) column number.
	Column int
}

// IsValid reports whether s carries a source location (Line > 0).
func (s Span) IsValid() bool {
	return s.Line > 0
}

// Merge returns the smallest Span covering both s and other.
// If one span is invalid, the other is returned.
func (s Span) Merge(other Span) Span {
	if !s.IsValid() {
		return other
	}
	if !other.IsValid() {
		return s
	}
	if other.Offset < s.Offset {
		s, other = other, s
	}
	s.End = max(s.End, other.End)
	return s
}

// String formats s as "line:column", or "" if s is invalid.
func (s Span) String() string {
	if !s.IsValid() {
		return ""
	}
	return strconv.Itoa(s.Line) + ":" + strconv.Itoa(s.Column)
}

// ErrorKind categorizes errors raised during parsing, JSON
// conversion, or Go value marshaling/unmarshaling.
//
// ErrorKind implements error so callers can match categories either by
// comparing err.Kind directly or via errors.Is(err, delin.ErrDuplicateKey).
type ErrorKind string

const (
	// ErrUnexpectedChar indicates an unexpected character at the lexical level.
	ErrUnexpectedChar ErrorKind = "UnexpectedChar"
	// ErrUnexpectedEOF indicates input ended before a token or container finished.
	ErrUnexpectedEOF ErrorKind = "UnexpectedEOF"
	// ErrSyntax indicates a syntactic error such as an unexpected token or missing separator.
	ErrSyntax ErrorKind = "Syntax"
	// ErrUnterminatedString indicates an unclosed double-quoted string literal.
	ErrUnterminatedString ErrorKind = "UnterminatedString"
	// ErrInvalidEscape indicates an invalid escape sequence or unpaired UTF-16 surrogate.
	ErrInvalidEscape ErrorKind = "InvalidEscape"
	// ErrControlChar indicates an unescaped forbidden control character.
	ErrControlChar ErrorKind = "ControlChar"
	// ErrInvalidBlockString indicates a \\ block string did not start on its own line.
	ErrInvalidBlockString ErrorKind = "InvalidBlockString"
	// ErrInvalidNumber indicates a malformed numeric literal.
	ErrInvalidNumber ErrorKind = "InvalidNumber"
	// ErrNumberOutOfRange indicates an integer overflowed Int128 or target Go integer width,
	// or a floating-point literal overflowed finite float64.
	ErrNumberOutOfRange ErrorKind = "NumberOutOfRange"
	// ErrNonFiniteFloat indicates a NaN or infinite floating-point value.
	ErrNonFiniteFloat ErrorKind = "NonFiniteFloat"
	// ErrDuplicateKey indicates a duplicate leaf key in the same lexical object scope.
	ErrDuplicateKey ErrorKind = "DuplicateKey"
	// ErrPathConflict indicates a key collided between a non-object value and an object path.
	ErrPathConflict ErrorKind = "PathConflict"
	// ErrReopenedExplicitObject indicates an explicit { ... } object was reopened via dotted
	// path folding, or an implicit folded object was redefined as an explicit { ... } object.
	ErrReopenedExplicitObject ErrorKind = "ReopenedExplicitObject"
	// ErrDepthLimitExceeded indicates container or folded-path nesting exceeded MaxDepth.
	ErrDepthLimitExceeded ErrorKind = "DepthLimitExceeded"
	// ErrInvalidUTF8 indicates input bytes or a string value contained invalid UTF-8.
	ErrInvalidUTF8 ErrorKind = "InvalidUTF8"
	// ErrKeyMustBeString indicates a map key cannot be encoded as a string during Marshal.
	ErrKeyMustBeString ErrorKind = "KeyMustBeString"
	// ErrTypeMismatch indicates a Value kind does not match the Go destination type in Unmarshal.
	ErrTypeMismatch ErrorKind = "TypeMismatch"
	// ErrUnsupportedType indicates an unsupported Go type or cyclic value in Marshal or Unmarshal.
	ErrUnsupportedType ErrorKind = "UnsupportedType"
)

// Error returns the string name of the error kind, allowing ErrorKind values
// to be used directly as targets in errors.Is checks.
func (k ErrorKind) Error() string {
	return string(k)
}

// Error is a structured diagnostic error returned by Delin parsing,
// JSON conversion, and marshaling/unmarshaling operations.
//
// When created from source text, Error extracts single-line caret snippets at
// construction time without retaining the full input buffer. Calling Error()
// renders the message, 1-based line:column location, offending source line
// with caret underline, and any previous definition snippet for key conflicts.
type Error struct {
	// Kind is the structured error category.
	Kind ErrorKind
	// Message is the single-line human-readable description without snippets.
	Message string
	// Span is the primary source range, if the error originated from source text.
	Span Span
	// Previous is the earlier conflicting definition's source range, if applicable
	// (zero Span with !Previous.IsValid() when unset).
	Previous Span
	// Key is the colliding decoded key segment for key or path conflict errors.
	Key string
	// Err is an optional underlying error (for example from custom Unmarshaler
	// or encoding.TextUnmarshaler implementations).
	Err error

	snippet         string
	previousSnippet string
}

// Error formats the diagnostic message along with any attached source line
// caret snippet and related previous-definition snippet.
func (e *Error) Error() string {
	message := e.Message
	if e.snippet != "" {
		message += e.snippet
	} else if e.Span.IsValid() {
		message += " at " + e.Span.String()
	}
	if e.previousSnippet != "" {
		switch e.Kind {
		case ErrDuplicateKey, ErrPathConflict, ErrReopenedExplicitObject:
			message += "\nnote: previous definition here"
		default:
			message += "\nnote: related location"
		}
		message += e.previousSnippet
	}
	return message
}

// Is reports whether target matches e.Kind (when target is an ErrorKind).
func (e *Error) Is(target error) bool {
	kind, ok := target.(ErrorKind)
	return ok && e.Kind == kind
}

// Unwrap returns the underlying error e.Err, if any.
func (e *Error) Unwrap() error {
	return e.Err
}

func newError(kind ErrorKind, message string) *Error {
	return &Error{Kind: kind, Message: strings.ReplaceAll(strings.ReplaceAll(message, "\r", " "), "\n", " ")}
}

func (e *Error) at(src string, span Span) *Error {
	e.Span = span
	e.snippet = snippet(src, span)
	return e
}

func snippet(src string, span Span) string {
	offset := min(max(span.Offset, 0), len(src))
	start := strings.LastIndexByte(src[:offset], '\n') + 1
	end := len(src)
	if n := strings.IndexByte(src[offset:], '\n'); n >= 0 {
		end = offset + n
		if end > offset && src[end-1] == '\r' {
			end--
		}
	}
	text := strings.ReplaceAll(src[start:end], "\r", " ")
	var b strings.Builder
	line := strconv.Itoa(span.Line)
	fmt.Fprintf(&b, " at %s\n%s | %s\n%s | ", span, line, text, strings.Repeat(" ", len(line)))
	for _, c := range src[start:offset] {
		if c == '\t' {
			b.WriteByte('\t')
		} else {
			b.WriteByte(' ')
		}
	}
	width := utf8.RuneCountInString(src[offset:max(offset, min(span.End, end))])
	b.WriteString(strings.Repeat("^", max(1, width)))
	return b.String()
}

// Use the same escaping for diagnostic keys and characters as Rust's Debug.
func diagnosticQuote(s string, quote rune) string {
	var b strings.Builder
	b.WriteRune(quote)
	for _, c := range s {
		switch c {
		case quote, '\\':
			b.WriteByte('\\')
			b.WriteRune(c)
		case '\n':
			b.WriteString("\\n")
		case '\r':
			b.WriteString("\\r")
		case '\t':
			b.WriteString("\\t")
		case 0:
			b.WriteString("\\0")
		case '\uff9e', '\uff9f':
			// Rust prints the two halfwidth Katakana voicing marks literally.
			b.WriteRune(c)
		default:
			if unicode.IsPrint(c) && !unicode.In(c, unicode.Mn, unicode.Me, unicode.Other_Grapheme_Extend, unicode.Other_Default_Ignorable_Code_Point) {
				b.WriteRune(c)
			} else {
				fmt.Fprintf(&b, "\\u{%x}", c)
			}
		}
	}
	b.WriteRune(quote)
	return b.String()
}

func conflictError(src string, kind ErrorKind, key string, span, previous Span) *Error {
	message := "duplicate key "
	switch kind {
	case ErrPathConflict:
		message = "path conflict at key "
	case ErrReopenedExplicitObject:
		message = "cannot reopen explicit object at key "
	}
	e := newError(kind, message+diagnosticQuote(key, '"')).at(src, span)
	e.Key = strings.Clone(key)
	e.Previous = previous
	e.previousSnippet = snippet(src, previous)
	return e
}

func depthError() *Error {
	return newError(ErrDepthLimitExceeded, fmt.Sprintf("maximum nesting depth of %d exceeded", MaxDepth))
}

func invalidUTF8() *Error {
	return newError(ErrInvalidUTF8, "invalid UTF-8")
}
