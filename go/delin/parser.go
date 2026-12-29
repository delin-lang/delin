package delin

import "unicode/utf8"

// Parse parses Delin (.dln) UTF-8 bytes directly into a semantic [Value].
//
// It enforces all normative rules in spec/delin.abnf: valid UTF-8 without a
// BOM, unique member names per lexical scope, paired UTF-16 surrogates in
// string escapes, exact Int128 integers, finite float64 Decimals, and maximum
// container and folded-path nesting depth [MaxDepth].
//
// Parsing runs in O(N) time using map-accelerated per-scope conflict detection.
func Parse(data []byte) (Value, error) {
	if !utf8.Valid(data) {
		return Value{}, invalidUTF8()
	}
	p := parser{lexer: newLexer(string(data))}
	var err error
	p.current, err = p.lexer.next(0)
	if err != nil {
		return Value{}, err
	}
	if p.current.kind == tokEOF {
		return ObjectValue(nil), nil
	}

	first, err := p.bump()
	if err != nil {
		return Value{}, err
	}
	if first.isKey() {
		if p.current.kind == tokColon || p.current.kind == tokDot && first.span.End == p.current.span.Offset {
			obj, err := p.members(1, first)
			if err != nil {
				return Value{}, err
			}
			return ObjectValue(obj), nil
		}
		if first.kind == tokBare {
			return Value{}, p.syntax("expected '.' or ':' after key")
		}
	}
	value, err := p.value(first, 0)
	if err != nil {
		return Value{}, err
	}
	if p.current.kind != tokEOF {
		return Value{}, p.syntax("expected end of document")
	}
	return value, nil
}

type parser struct {
	lexer   *lexer
	current token
	endLine int
}

func (t token) isKey() bool {
	switch t.kind {
	case tokString, tokBare, tokTrue, tokFalse, tokNull:
		return true
	}
	return false
}

func (p *parser) bump() (token, error) {
	first := p.current
	p.endLine = p.lexer.line
	var err error
	p.current, err = p.lexer.next(p.endLine)
	return first, err
}

func (p *parser) syntax(message string) *Error {
	return newError(ErrSyntax, message).at(p.lexer.src, p.current.span)
}

func (p *parser) expected(t token, message string) *Error {
	if t.kind == tokEOF {
		return newError(ErrUnexpectedEOF, "unexpected end of input").at(p.lexer.src, t.span)
	}
	return newError(ErrSyntax, message).at(p.lexer.src, t.span)
}

func (p *parser) value(first token, depth int) (Value, error) {
	var v Value
	switch first.kind {
	case tokLBrace, tokLBracket:
		if depth >= MaxDepth {
			return Value{}, depthError().at(p.lexer.src, first.span)
		}
		if first.kind == tokLBrace {
			obj, err := p.members(depth+1, token{})
			if err != nil {
				return Value{}, err
			}
			v = ObjectValue(obj)
		} else {
			elements, err := p.elements(depth + 1)
			if err != nil {
				return Value{}, err
			}
			v = ArrayValue(elements)
		}
		if _, err := p.bump(); err != nil {
			return Value{}, err
		}
	case tokNull:
		v = NullValue()
	case tokTrue, tokFalse:
		v = BoolValue(first.kind == tokTrue)
	case tokInt:
		v = IntValue(first.i128)
	case tokFloat:
		v = FloatValue(first.dec)
	case tokString, tokBlockString:
		v = StringValue(first.str)
	default:
		return Value{}, p.expected(first, "expected a value")
	}
	return v, nil
}

func (p *parser) elements(depth int) ([]Value, error) {
	var values []Value
	for p.current.kind != tokRBracket {
		first, err := p.bump()
		if err != nil {
			return nil, err
		}
		v, err := p.value(first, depth)
		if err != nil {
			return nil, err
		}
		if err := p.separator(tokRBracket); err != nil {
			return nil, err
		}
		values = append(values, v)
	}
	return values, nil
}

// An implicit root has already consumed its first key to disambiguate it
// from a quoted string or keyword used as a root scalar.
func (p *parser) members(depth int, first token) (*Object, error) {
	closing := tokRBrace
	if first.kind != tokEOF {
		closing = tokEOF
	}
	obj := NewObject()
	scope := make(keyScope)
	for first.kind != tokEOF || p.current.kind != closing {
		key := first
		if key.kind == tokEOF {
			var err error
			key, err = p.bump()
			if err != nil {
				return nil, err
			}
		}
		first = token{}
		segments, err := p.keySegments(key, depth)
		if err != nil {
			return nil, err
		}
		start, err := p.bump()
		if err != nil {
			return nil, err
		}
		v, err := p.value(start, depth+len(segments)-1)
		if err != nil {
			return nil, err
		}
		if err := scope.insert(obj, segments, v, p.lexer.src); err != nil {
			return nil, err
		}
		if err := p.separator(closing); err != nil {
			return nil, err
		}
	}
	return obj, nil
}

type keySegment struct {
	name string
	span Span
}

func (p *parser) keySegments(key token, depth int) ([]keySegment, error) {
	var segments []keySegment
	for {
		if !key.isKey() {
			return nil, p.expected(key, "expected a key")
		}
		segments = append(segments, keySegment{name: key.str, span: key.span})
		if p.current.kind != tokDot {
			break
		}
		if key.span.End != p.current.span.Offset {
			return nil, p.syntax("expected '.' immediately after key")
		}
		if depth+len(segments) > MaxDepth {
			return nil, depthError().at(p.lexer.src, p.current.span)
		}
		dot, err := p.bump()
		if err != nil {
			return nil, err
		}
		if dot.span.End != p.current.span.Offset {
			return nil, p.syntax("expected a key immediately after '.'")
		}
		key, err = p.bump()
		if err != nil {
			return nil, err
		}
	}
	if p.current.kind != tokColon {
		return nil, p.expected(p.current, "expected ':' after key path")
	}
	_, err := p.bump()
	return segments, err
}

func (p *parser) separator(closing tokenKind) error {
	if p.current.kind == tokComma {
		if _, err := p.bump(); err != nil {
			return err
		}
	} else if p.current.kind != closing {
		if closing == tokRBracket {
			return p.expected(p.current, "expected ',' or ']' after array element")
		}
		if p.current.span.Line == p.endLine {
			return p.expected(p.current, "expected ',' or a line break between members")
		}
	}
	return nil
}

// Only implicit prefixes retain a child scope. Explicit objects close
// their own scope as soon as their closing brace is consumed.
type keyScope map[string]struct {
	span     Span
	children keyScope
}

func (scope keyScope) insert(obj *Object, segments []keySegment, v Value, src string) error {
	for i, seg := range segments {
		leaf := i == len(segments)-1
		prior, found := scope[seg.name]
		if !found {
			prior.span = seg.span
			if leaf {
				scope[seg.name] = prior
				obj.Set(seg.name, v)
				return nil
			}
			prior.children = make(keyScope)
			scope[seg.name] = prior
			child := NewObject()
			obj.Set(seg.name, ObjectValue(child))
			obj, scope = child, prior.children
			continue
		}
		old, _ := obj.Get(seg.name)
		if !leaf && prior.children != nil {
			obj, scope = old.obj, prior.children
			continue
		}
		kind := ErrPathConflict
		if leaf && prior.children == nil {
			if (old.kind == KindObject) == (v.kind == KindObject) {
				kind = ErrDuplicateKey
			}
		} else if !leaf && old.kind == KindObject || leaf && v.kind == KindObject {
			kind = ErrReopenedExplicitObject
		}
		return conflictError(src, kind, seg.name, seg.span, prior.span)
	}
	return nil
}
