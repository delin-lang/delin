package delin

import "unicode/utf8"

// Parse parses Delin (.dln) UTF-8 bytes directly into a semantic [Value].
//
// It enforces all normative rules in spec/delin.abnf: valid UTF-8 without a
// BOM, unique member names per lexical scope, paired UTF-16 surrogates in
// string escapes, exact Int128 integers, finite float64 Decimals, and maximum
// container and folded-path nesting depth [MaxDepth].
func Parse(data []byte) (Value, error) {
	doc, err := ParseDocument(data)
	if err != nil {
		return Value{}, err
	}
	return doc.value, nil
}

// ParseDocument parses Delin (.dln) UTF-8 bytes into a trivia- and
// path-folding-preserving [*Document] pairing its CST with its semantic [Value].
//
// Parsing runs in O(N) time using map-accelerated per-scope conflict detection
// for duplicate keys, scalar/object path conflicts, and reopened explicit objects.
func ParseDocument(data []byte) (*Document, error) {
	if !utf8.Valid(data) {
		return nil, invalidUTF8()
	}
	p := parser{lexer: newLexer(string(data))}
	var err error
	p.current, err = p.lexer.next(0, &p.trivia)
	if err != nil {
		return nil, err
	}
	if p.current.kind == tokEOF {
		return &Document{root: &DocNode{Kind: KindObject}, value: ObjectValue(nil), implicitRoot: true, trailingTrivia: p.trivia}, nil
	}

	leading := p.takeTrivia()
	first, err := p.bump()
	if err != nil {
		return nil, err
	}
	if first.isKey() {
		if p.current.kind == tokColon || p.current.kind == tokDot && first.span.End == p.current.span.Offset {
			root := &DocNode{Kind: KindObject}
			obj, err := p.members(root, 1, first, leading)
			if err != nil {
				return nil, err
			}
			return &Document{root: root, value: ObjectValue(obj), implicitRoot: true, trailingTrivia: p.trivia}, nil
		}
		if first.kind == tokBare {
			return nil, p.syntax("expected '.' or ':' after key")
		}
	}
	root, value, err := p.value(first, 0)
	if err != nil {
		return nil, err
	}
	if p.current.kind != tokEOF {
		return nil, p.syntax("expected end of document")
	}
	comment := p.trailingComment(p.endLine)
	return &Document{root: root, value: value, leadingTrivia: leading, trailingComment: comment, trailingTrivia: p.trivia}, nil
}

type parser struct {
	lexer   *lexer
	current token
	endLine int
	trivia  []TriviaItem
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
	p.current, err = p.lexer.next(p.endLine, &p.trivia)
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

func (p *parser) takeTrivia() []TriviaItem {
	items := p.trivia
	p.trivia = nil
	return items
}

func (p *parser) trailingComment(line int) *Comment {
	if len(p.trivia) == 0 || p.trivia[0].Kind != TriviaComment || p.trivia[0].Comment.Span.Line != line {
		return nil
	}
	comment := &p.trivia[0].Comment
	p.trivia = p.trivia[1:]
	return comment
}

func (p *parser) value(first token, depth int) (*DocNode, Value, error) {
	n := &DocNode{Span: first.span}
	var v Value
	switch first.kind {
	case tokLBrace, tokLBracket:
		if depth >= MaxDepth {
			return nil, Value{}, depthError().at(p.lexer.src, first.span)
		}
		if first.kind == tokLBrace {
			obj, err := p.members(n, depth+1, token{}, nil)
			if err != nil {
				return nil, Value{}, err
			}
			v = ObjectValue(obj)
		} else {
			elements, err := p.elements(n, depth+1)
			if err != nil {
				return nil, Value{}, err
			}
			v = ArrayValue(elements)
		}
		n.TrailingTrivia = p.takeTrivia()
		close, err := p.bump()
		if err != nil {
			return nil, Value{}, err
		}
		n.Span.End = close.span.End
	case tokNull:
		v = NullValue()
	case tokTrue, tokFalse:
		n.Bool = first.kind == tokTrue
		v = BoolValue(n.Bool)
	case tokInt:
		n.Int = first.i128
		v = IntValue(n.Int)
	case tokFloat:
		n.Float = first.dec
		v = FloatValue(n.Float)
	case tokString, tokBlockString:
		n.Str = first.str
		if first.kind == tokBlockString {
			n.Style = StringBlock
		}
		v = StringValue(n.Str)
	default:
		return nil, Value{}, p.expected(first, "expected a value")
	}
	n.Kind = v.kind
	return n, v, nil
}

func (p *parser) elements(n *DocNode, depth int) ([]Value, error) {
	var values []Value
	for p.current.kind != tokRBracket {
		leading := p.takeTrivia()
		first, err := p.bump()
		if err != nil {
			return nil, err
		}
		child, v, err := p.value(first, depth)
		if err != nil {
			return nil, err
		}
		comment, err := p.separator(tokRBracket)
		if err != nil {
			return nil, err
		}
		n.Elements = append(n.Elements, DocElement{LeadingTrivia: leading, Value: child, TrailingComment: comment, Span: child.Span})
		values = append(values, v)
	}
	return values, nil
}

// An implicit root has already consumed its first key to disambiguate it
// from a quoted string or keyword used as a root scalar.
func (p *parser) members(n *DocNode, depth int, first token, leading []TriviaItem) (*Object, error) {
	closing := tokRBrace
	if first.kind != tokEOF {
		closing = tokEOF
	}
	obj := NewObject()
	scope := make(keyScope)
	for first.kind != tokEOF || p.current.kind != closing {
		key := first
		if key.kind == tokEOF {
			leading = p.takeTrivia()
			var err error
			key, err = p.bump()
			if err != nil {
				return nil, err
			}
		}
		first = token{}
		path, err := p.keyPath(key, depth)
		if err != nil {
			return nil, err
		}
		postColon := p.takeTrivia()
		start, err := p.bump()
		if err != nil {
			return nil, err
		}
		child, v, err := p.value(start, depth+len(path.Segments)-1)
		if err != nil {
			return nil, err
		}
		if err := scope.insert(obj, path, v, p.lexer.src); err != nil {
			return nil, err
		}
		comment, err := p.separator(closing)
		if err != nil {
			return nil, err
		}
		n.Entries = append(n.Entries, DocEntry{
			LeadingTrivia: leading, Path: path, PostColonTrivia: postColon, Value: child,
			TrailingComment: comment, Span: path.Span.Merge(child.Span),
		})
	}
	return obj, nil
}

func (p *parser) keyPath(key token, depth int) (KeyPath, error) {
	path := KeyPath{Span: key.span}
	for {
		if !key.isKey() {
			return KeyPath{}, p.expected(key, "expected a key")
		}
		path.Segments = append(path.Segments, KeySegment{Name: key.str, Span: key.span})
		if p.current.kind != tokDot {
			break
		}
		if key.span.End != p.current.span.Offset {
			return KeyPath{}, p.syntax("expected '.' immediately after key")
		}
		if depth+len(path.Segments) > MaxDepth {
			return KeyPath{}, depthError().at(p.lexer.src, p.current.span)
		}
		dot, err := p.bump()
		if err != nil {
			return KeyPath{}, err
		}
		if dot.span.End != p.current.span.Offset {
			return KeyPath{}, p.syntax("expected a key immediately after '.'")
		}
		key, err = p.bump()
		if err != nil {
			return KeyPath{}, err
		}
	}
	path.Span.End = key.span.End
	if p.current.kind != tokColon {
		return KeyPath{}, p.expected(p.current, "expected ':' after key path")
	}
	_, err := p.bump()
	return path, err
}

func (p *parser) separator(closing tokenKind) (*Comment, error) {
	line := p.endLine
	if p.current.kind == tokComma {
		if _, err := p.bump(); err != nil {
			return nil, err
		}
	} else if p.current.kind != closing {
		if closing == tokRBracket {
			return nil, p.expected(p.current, "expected ',' or ']' after array element")
		}
		if p.current.span.Line == line {
			return nil, p.expected(p.current, "expected ',' or a line break between members")
		}
	}
	return p.trailingComment(line), nil
}

// Only implicit prefixes retain a child scope. Explicit objects close
// their own scope as soon as their closing brace is consumed.
type keyScope map[string]struct {
	span     Span
	children keyScope
}

func (scope keyScope) insert(obj *Object, path KeyPath, v Value, src string) error {
	for i, seg := range path.Segments {
		leaf := i == len(path.Segments)-1
		prior, found := scope[seg.Name]
		if !found {
			prior.span = seg.Span
			if leaf {
				scope[seg.Name] = prior
				obj.Set(seg.Name, v)
				return nil
			}
			prior.children = make(keyScope)
			scope[seg.Name] = prior
			child := NewObject()
			obj.Set(seg.Name, ObjectValue(child))
			obj, scope = child, prior.children
			continue
		}
		old, _ := obj.Get(seg.Name)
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
		return conflictError(src, kind, seg.Name, seg.Span, prior.span)
	}
	return nil
}
