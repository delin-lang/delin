package delin

import (
	"bytes"
	"encoding/json"
	"strconv"
	"unicode/utf8"
)

// ToJSON parses Delin (.dln) bytes and encodes the resulting semantic value as
// compact single-line RFC 8259 JSON.
func ToJSON(data []byte) ([]byte, error) {
	v, err := Parse(data)
	if err != nil {
		return nil, err
	}
	return encodeJSON(v), nil
}

// ToJSONIndent parses Delin (.dln) bytes and encodes the resulting semantic
// value as pretty-printed RFC 8259 JSON using prefix and indent, matching
// encoding/json.MarshalIndent.
func ToJSONIndent(data []byte, prefix, indent string) ([]byte, error) {
	b, err := ToJSON(data)
	if err != nil {
		return nil, err
	}
	return indentJSON(b, prefix, indent)
}

// ParseJSON parses strict RFC 8259 JSON bytes into a semantic [Value].
//
// Unlike Delin, strict JSON rejects comments, bare keys, trailing commas,
// \\ block strings, and implicit top-level objects. It enforces Delin's
// deterministic semantic rules: valid UTF-8 without BOM, unique object keys
// per scope, paired UTF-16 surrogates, exact Int128 integers, finite float64
// Decimals, and container nesting within [MaxDepth].
func ParseJSON(data []byte) (Value, error) {
	if !utf8.Valid(data) {
		return Value{}, invalidUTF8()
	}
	l := newLexer(string(data))
	v, err := l.jsonValue(0)
	if err != nil {
		return Value{}, err
	}
	l.jsonSpace()
	if l.peek() != eof {
		return Value{}, l.unexpected()
	}
	return v, nil
}

// FromJSON parses strict RFC 8259 JSON bytes (using [ParseJSON]) and renders
// the result as idiomatic canonical Delin (.dln) bytes.
func FromJSON(data []byte) ([]byte, error) {
	v, err := ParseJSON(data)
	if err != nil {
		return nil, err
	}
	return renderValue(v), nil
}

// FromJSONCompact converts strict JSON to single-line Delin with folded key
// paths and no trailing newline.
func FromJSONCompact(data []byte) ([]byte, error) {
	v, err := ParseJSON(data)
	if err != nil {
		return nil, err
	}
	return renderValueCompact(v), nil
}

func (l *lexer) jsonSpace() {
	l.horizontal()
	for l.peek() == '\r' || l.peek() == '\n' {
		l.bump()
		l.horizontal()
	}
}

func (l *lexer) jsonValue(depth int) (Value, error) {
	l.jsonSpace()
	start := l.point()
	switch r := l.peek(); r {
	case '{', '[':
		l.bump()
		if depth >= MaxDepth {
			return Value{}, depthError().at(l.src, l.span(start))
		}
		if r == '{' {
			return l.jsonObject(depth + 1)
		}
		return l.jsonArray(depth + 1)
	case '"':
		s, err := l.quoted(true)
		if err != nil {
			return Value{}, err
		}
		return StringValue(s), nil
	case 'n':
		return l.literal("null", NullValue())
	case 't':
		return l.literal("true", BoolValue(true))
	case 'f':
		return l.literal("false", BoolValue(false))
	case '+', '.':
		l.bump()
		return Value{}, invalidNumber().at(l.src, l.span(start))
	default:
		if r != '-' && !isDigit(r) {
			return Value{}, l.unexpected()
		}
		n, err := l.number(true)
		if err != nil {
			return Value{}, err
		}
		if n.kind == tokInt {
			return IntValue(n.i128), nil
		}
		return FloatValue(n.dec), nil
	}
}

func (l *lexer) literal(text string, v Value) (Value, error) {
	for _, r := range text {
		if !l.take(r) {
			return Value{}, l.unexpected()
		}
	}
	return v, nil
}

func (l *lexer) jsonObject(depth int) (Value, error) {
	obj := NewObject()
	l.jsonSpace()
	if l.take('}') {
		return ObjectValue(obj), nil
	}
	var spans []Span
	for {
		start := l.point()
		if l.peek() != '"' {
			return Value{}, l.unexpected()
		}
		key, err := l.quoted(true)
		if err != nil {
			return Value{}, err
		}
		span := l.span(start)
		if i := obj.find(key); i >= 0 {
			return Value{}, conflictError(l.src, ErrDuplicateKey, key, span, spans[i])
		}
		l.jsonSpace()
		if !l.take(':') {
			return Value{}, l.unexpected()
		}
		v, err := l.jsonValue(depth)
		if err != nil {
			return Value{}, err
		}
		obj.Set(key, v)
		spans = append(spans, span)
		l.jsonSpace()
		if l.take('}') {
			return ObjectValue(obj), nil
		}
		if !l.take(',') {
			return Value{}, l.unexpected()
		}
		l.jsonSpace()
	}
}

func (l *lexer) jsonArray(depth int) (Value, error) {
	l.jsonSpace()
	var values []Value
	if l.take(']') {
		return ArrayValue(values), nil
	}
	for {
		v, err := l.jsonValue(depth)
		if err != nil {
			return Value{}, err
		}
		values = append(values, v)
		l.jsonSpace()
		if l.take(']') {
			return ArrayValue(values), nil
		}
		if !l.take(',') {
			return Value{}, l.unexpected()
		}
	}
}

func encodeJSON(v Value) []byte {
	var out bytes.Buffer
	writeJSON(&out, v)
	return out.Bytes()
}

func indentJSON(data []byte, prefix, indent string) ([]byte, error) {
	var out bytes.Buffer
	if err := json.Indent(&out, data, prefix, indent); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

func writeJSON(out *bytes.Buffer, v Value) {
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
		writeQuoted(out, v.str)
	case KindArray:
		out.WriteByte('[')
		for i, elem := range v.arr {
			if i > 0 {
				out.WriteByte(',')
			}
			writeJSON(out, elem)
		}
		out.WriteByte(']')
	case KindObject:
		out.WriteByte('{')
		first := true
		for key, elem := range v.obj.All() {
			if !first {
				out.WriteByte(',')
			}
			first = false
			writeQuoted(out, key)
			out.WriteByte(':')
			writeJSON(out, elem)
		}
		out.WriteByte('}')
	}
}

// Keep non-ASCII and HTML characters literal in both Delin and JSON.
func writeQuoted(out *bytes.Buffer, s string) {
	const hex = "0123456789abcdef"
	out.WriteByte('"')
	start := 0
	for i := 0; i < len(s); i++ {
		c := s[i]
		if c >= ' ' && c != '"' && c != '\\' {
			continue
		}
		out.WriteString(s[start:i])
		start = i + 1
		out.WriteByte('\\')
		switch c {
		case '"', '\\':
			out.WriteByte(c)
		case '\b':
			out.WriteByte('b')
		case '\f':
			out.WriteByte('f')
		case '\n':
			out.WriteByte('n')
		case '\r':
			out.WriteByte('r')
		case '\t':
			out.WriteByte('t')
		default:
			out.WriteString("u00")
			out.WriteByte(hex[c>>4])
			out.WriteByte(hex[c&15])
		}
	}
	out.WriteString(s[start:])
	out.WriteByte('"')
}
