package delin

import (
	"fmt"
	"strings"
	"unicode/utf16"
	"unicode/utf8"
)

type tokenKind uint8

const (
	tokEOF tokenKind = iota
	tokLBrace
	tokRBrace
	tokLBracket
	tokRBracket
	tokColon
	tokComma
	tokDot
	tokBare
	tokString
	tokBlockString
	tokInt
	tokFloat
	tokTrue
	tokFalse
	tokNull
)

type token struct {
	kind tokenKind
	span Span
	str  string
	i128 Int128
	dec  Decimal
}

type lexer struct {
	src    string
	offset int
	line   int
	col    int
}

func newLexer(src string) *lexer {
	return &lexer{src: src, line: 1, col: 1}
}

const eof rune = -1

func isKeyStart(r rune) bool {
	return 'a' <= r && r <= 'z' || 'A' <= r && r <= 'Z' || r == '_' || r == '$'
}

func isDigit(r rune) bool { return '0' <= r && r <= '9' }

func isKeyChar(r rune) bool { return isKeyStart(r) || isDigit(r) || r == '-' }

func isLineChar(r rune) bool { return r == '\t' || r >= ' ' && r != 0x7f }

func (l *lexer) point() Span {
	return Span{Offset: l.offset, End: l.offset, Line: l.line, Column: l.col}
}

func (l *lexer) span(start Span) Span {
	start.End = l.offset
	return start
}

func (l *lexer) peek() rune {
	if l.offset == len(l.src) {
		return eof
	}
	r, _ := utf8.DecodeRuneInString(l.src[l.offset:])
	return r
}

func (l *lexer) bump() rune {
	return l.readRune(true)
}

// A raw CR in a Delin string is diagnosed as a single offending rune.
// Elsewhere (including JSON diagnostics), CRLF is one logical newline.
func (l *lexer) readRune(joinCRLF bool) rune {
	if l.offset == len(l.src) {
		return eof
	}
	r, n := utf8.DecodeRuneInString(l.src[l.offset:])
	l.offset += n
	if r == '\n' || (joinCRLF && r == '\r' && l.peek() == '\n') {
		if r == '\r' {
			l.offset++
		}
		l.line++
		l.col = 1
	} else {
		l.col++
	}
	return r
}

func (l *lexer) take(r rune) bool {
	if l.peek() != r {
		return false
	}
	l.bump()
	return true
}

func (l *lexer) horizontal() {
	for {
		r := l.peek()
		if r != ' ' && r != '\t' && (r != '\r' || strings.HasPrefix(l.src[l.offset:], "\r\n")) {
			return
		}
		l.bump()
	}
}

func (l *lexer) unexpected() *Error {
	start := l.point()
	r := l.bump()
	if r == eof {
		return newError(ErrUnexpectedEOF, "unexpected end of input").at(l.src, start)
	}
	return newError(ErrUnexpectedChar, "unexpected character "+diagnosticQuote(string(r), '\'')).at(l.src, l.span(start))
}

func (l *lexer) control(start Span, r rune) *Error {
	return newError(ErrControlChar, fmt.Sprintf("unescaped control character U+%04X", r)).at(l.src, l.span(start))
}

// Accumulate trivia across colons and commas until the parser knows its owner.
func (l *lexer) next(lastLine int, trivia *[]TriviaItem) (token, error) {
	for {
		l.horizontal()
		start := l.point()
		switch l.peek() {
		case '\r', '\n':
			if start.Line > lastLine {
				*trivia = append(*trivia, TriviaItem{Kind: TriviaBlankLine})
			}
			l.bump()
		case '#':
			l.bump()
			text, err := l.lineText(true)
			if err != nil {
				return token{}, err
			}
			lastLine = l.line
			c := Comment{Text: text, Span: l.span(start)}
			*trivia = append(*trivia, TriviaItem{Kind: TriviaComment, Comment: c})
		default:
			return l.scan(start, start.Line > lastLine)
		}
	}
}

func (l *lexer) scan(start Span, atLineStart bool) (token, error) {
	var t token
	var err error
	r := l.peek()
	switch r {
	case eof:
		t.kind = tokEOF
	case '{':
		t.kind = tokLBrace
		l.bump()
	case '}':
		t.kind = tokRBrace
		l.bump()
	case '[':
		t.kind = tokLBracket
		l.bump()
	case ']':
		t.kind = tokRBracket
		l.bump()
	case ':':
		t.kind = tokColon
		l.bump()
	case ',':
		t.kind = tokComma
		l.bump()
	case '.':
		if l.offset+1 < len(l.src) && isDigit(rune(l.src[l.offset+1])) {
			return l.number(false)
		}
		t.kind = tokDot
		l.bump()
	case '"':
		t.kind = tokString
		t.str, err = l.quoted(false)
	case '\\':
		if !strings.HasPrefix(l.src[l.offset:], "\\\\") {
			return token{}, l.unexpected()
		}
		l.bump()
		l.bump()
		if !atLineStart {
			return token{}, newError(ErrInvalidBlockString, "block string must start on its own line").at(l.src, l.span(start))
		}
		t.kind = tokBlockString
		t.str, err = l.block()
	default:
		if r == '-' || r == '+' || isDigit(r) {
			return l.number(false)
		}
		if !isKeyStart(r) {
			return token{}, l.unexpected()
		}
		for isKeyChar(l.peek()) {
			l.bump()
		}
		t.str = l.src[start.Offset:l.offset]
		switch t.str {
		case "true":
			t.kind = tokTrue
		case "false":
			t.kind = tokFalse
		case "null":
			t.kind = tokNull
		default:
			t.kind = tokBare
		}
	}
	t.span = l.span(start)
	return t, err
}

func (l *lexer) lineText(comment bool) (string, error) {
	start := l.offset
	for {
		if r := l.peek(); r == eof || r == '\n' || strings.HasPrefix(l.src[l.offset:], "\r\n") {
			return l.src[start:l.offset], nil
		}
		pos := l.point()
		if r := l.bump(); !isLineChar(r) && !(comment && r == '\r') {
			return "", l.control(pos, r)
		}
	}
}

func (l *lexer) block() (string, error) {
	var b strings.Builder
	for {
		line, err := l.lineText(false)
		if err != nil {
			return "", err
		}
		b.WriteString(line)
		if l.peek() == eof {
			break
		}
		// Leave the last newline for the enclosing array or object separator.
		next := *l
		next.bump()
		next.horizontal()
		if !next.take('\\') || !next.take('\\') {
			break
		}
		*l = next
		b.WriteByte('\n')
	}
	return b.String(), nil
}

func (l *lexer) quoted(strict bool) (string, error) {
	start := l.point()
	l.bump()
	var b strings.Builder
	for {
		pos := l.point()
		r := l.readRune(strict)
		switch r {
		case '"':
			return b.String(), nil
		case eof:
			return "", newError(ErrUnterminatedString, "unterminated string").at(l.src, l.span(start))
		case '\\':
			if !strict && l.peek() == eof {
				return "", newError(ErrUnterminatedString, "unterminated string").at(l.src, l.span(start))
			}
			ch, err := l.escape(pos, strict)
			if err != nil {
				return "", err
			}
			b.WriteRune(ch)
		default:
			if r < ' ' {
				return "", l.control(pos, r)
			}
			b.WriteRune(r)
		}
	}
}

func (l *lexer) invalidEscape(start Span) *Error {
	return newError(ErrInvalidEscape, "invalid escape sequence: "+l.src[start.Offset:l.offset]).at(l.src, l.span(start))
}

func (l *lexer) escape(start Span, strict bool) (rune, error) {
	switch r := l.readRune(strict); r {
	case '"', '\\', '/':
		return r, nil
	case 'b':
		return '\b', nil
	case 'f':
		return '\f', nil
	case 'n':
		return '\n', nil
	case 'r':
		return '\r', nil
	case 't':
		return '\t', nil
	case 'u':
		high, err := l.hexQuad(start, strict)
		if err != nil || !utf16.IsSurrogate(high) {
			return high, err
		}
		if high >= 0xdc00 {
			return 0, l.invalidEscape(start)
		}
		// JSON diagnoses the entire pair; Delin locates a malformed second
		// escape at its own backslash.
		second := start
		if !strict {
			if !strings.HasPrefix(l.src[l.offset:], "\\u") {
				return 0, l.invalidEscape(start)
			}
			second = l.point()
		}
		if !l.take('\\') || !l.take('u') {
			return 0, l.invalidEscape(start)
		}
		low, err := l.hexQuad(second, strict)
		if err != nil {
			return 0, err
		}
		if low < 0xdc00 || low > 0xdfff {
			return 0, l.invalidEscape(start)
		}
		return utf16.DecodeRune(high, low), nil
	default:
		return 0, l.invalidEscape(start)
	}
}

func (l *lexer) hexQuad(start Span, strict bool) (rune, error) {
	var code rune
	for range 4 {
		if !strict && l.peek() == '"' {
			return 0, l.invalidEscape(start)
		}
		c := l.readRune(strict)
		code *= 16
		switch {
		case isDigit(c):
			code += c - '0'
		case 'A' <= c && c <= 'F':
			code += c - 'A' + 10
		case 'a' <= c && c <= 'f':
			code += c - 'a' + 10
		default:
			return 0, l.invalidEscape(start)
		}
	}
	return code, nil
}

func (l *lexer) digits() bool {
	start := l.offset
	for isDigit(l.peek()) {
		l.bump()
	}
	return l.offset != start
}

// scanNumber returns whether the token contains a fraction or exponent.
// Delin includes malformed key-like suffixes in one diagnostic, while JSON
// leaves unrelated characters for the enclosing grammar.
func (l *lexer) scanNumber(strict bool) (bool, *Error) {
	l.take('-')
	start := l.offset
	valid := l.digits() && (l.offset == start+1 || l.src[start] != '0')
	if strict && !valid {
		return false, invalidNumber()
	}
	fraction := l.take('.')
	if fraction && !l.digits() {
		if strict {
			return false, invalidNumber()
		}
		valid = false
	}
	exponent := l.take('e') || l.take('E')
	if exponent {
		if !l.take('-') {
			l.take('+')
		}
		if !l.digits() {
			if strict {
				return false, invalidNumber()
			}
			valid = false
		}
	}
	if strict {
		switch l.peek() {
		case '.', 'e', 'E', '+', '-':
			l.bump()
			valid = false
		}
	} else {
		for r := l.peek(); isKeyChar(r) || r == '.' || r == '+'; r = l.peek() {
			valid = false
			l.bump()
		}
	}
	if !valid {
		return false, invalidNumber()
	}
	return fraction || exponent, nil
}

func (l *lexer) number(strict bool) (token, error) {
	start := l.point()
	floating, err := l.scanNumber(strict)
	t := token{span: l.span(start)}
	if err != nil {
		return token{}, err.at(l.src, t.span)
	}
	text := l.src[start.Offset:l.offset]
	var ok bool
	if floating {
		t.kind = tokFloat
		t.dec, ok = parseDecimal(text)
	} else {
		t.kind = tokInt
		digits, negative := strings.CutPrefix(text, "-")
		t.i128, ok = parseMagnitude(digits, negative)
	}
	if !ok {
		return token{}, numberOutOfRange().at(l.src, t.span)
	}
	return t, nil
}
