//! `O(N)` recursive-descent parser for Delin (`.dln`) with `HashMap`-accelerated
//! per-scope lexical conflict detection and lossless trivia attachment.
//!
//! # Implementation Contract
//!
//! - Enforces every grammar production and normative rule in `delin.abnf` in a
//!   single `O(N)` pass with zero external I/O.
//! - Uses `HashMap`-accelerated per-scope conflict tables distinguishing
//!   implicitly opened intermediate objects (`a.b: ...`), explicitly closed
//!   `{ ... }` objects (`a: { ... }`), and scalar/array leaf values (`a: 1`)
//!   within each lexical `{ ... }` or implicit root scope.
//! - Enforces [`crate::error::MAX_DEPTH`] (`128`) on nested containers and
//!   folded key paths, returning [`crate::error::ErrorKind::DepthLimitExceeded`]
//!   before overflowing the call stack.

use std::collections::HashMap;
use std::collections::hash_map::Entry;
use std::mem;
use std::str::FromStr;

use crate::doc::{
    Comment, DocArray, DocElement, DocEntry, DocNode, DocObject, Document, KeyPath, KeySegment,
    StringStyle, Trivia, TriviaItem,
};
use crate::error::{Error, ErrorKind, MAX_DEPTH, Position, Result, Span};
use crate::lexer::{Lexer, Token, TokenKind};
use crate::value::{Object, Value};

/// Parses a `.dln` document into a trivia- and path-folding-preserving [`Document`].
///
/// Runs in `O(N)` time with zero external I/O, enforcing all `delin.abnf` grammar
/// rules, per-scope lexical conflict rules, and [`crate::error::MAX_DEPTH`].
pub fn parse(input: &str) -> Result<Document> {
    let mut lexer = Lexer::new(input);
    let mut leading = Trivia::default();
    let token = next_significant(&mut lexer, 0, &mut leading)?;
    let mut parser = Parser {
        input,
        lexer,
        token,
        trivia: Trivia::default(),
        end: Position::start(),
    };
    if parser.token.kind == TokenKind::Eof {
        return Ok(Document::from_parsed(
            Value::Object(Object::new()),
            DocNode::Object(DocObject::default()),
            true,
            Trivia::default(),
            None,
            leading,
        ));
    }

    let first = parser.bump()?;
    if matches!(
        first.kind,
        TokenKind::BareKey(_) | TokenKind::QuotedString(_)
    ) {
        if parser.token.kind == TokenKind::Colon
            || (parser.token.kind == TokenKind::Dot
                && first.span.end.offset == parser.token.span.start.offset)
        {
            let (object, value) = parser.members(1, Some((leading, first)))?;
            return Ok(Document::from_parsed(
                Value::Object(value),
                DocNode::Object(object),
                true,
                Trivia::default(),
                None,
                parser.trivia,
            ));
        }
        if matches!(first.kind, TokenKind::BareKey(key) if !matches!(key, "true" | "false" | "null"))
        {
            return Err(parser.syntax("expected '.' or ':' after key"));
        }
    }

    let (root, value) = parser.value(first, 0)?;
    if parser.token.kind != TokenKind::Eof {
        return Err(parser.syntax("expected end of document"));
    }
    let comment = parser.trailing_comment(parser.end.line);
    Ok(Document::from_parsed(
        value,
        root,
        false,
        leading,
        comment,
        parser.trivia,
    ))
}

/// Parses a `.dln` document directly into its semantic [`Value`].
pub fn parse_value(input: &str) -> Result<Value> {
    parse(input).map(Document::into_value)
}

impl FromStr for Document {
    type Err = Error;

    fn from_str(s: &str) -> Result<Self> {
        parse(s)
    }
}

impl FromStr for Value {
    type Err = Error;

    fn from_str(s: &str) -> Result<Self> {
        parse_value(s)
    }
}

// Accumulate trivia across ':' and ',' until its owner is known.
fn next_significant<'a>(
    lexer: &mut Lexer<'a>,
    mut last_content_line: usize,
    trivia: &mut Trivia,
) -> Result<Token<'a>> {
    loop {
        let token = lexer.next_token()?;
        match token.kind {
            TokenKind::Newline => {
                if token.span.start.line > last_content_line {
                    trivia.push_blank_line();
                }
            }
            TokenKind::Comment(text) => {
                last_content_line = token.span.end.line;
                trivia.push_comment(Comment::new(text, Some(token.span)));
            }
            _ => return Ok(token),
        }
    }
}

struct Parser<'a> {
    input: &'a str,
    lexer: Lexer<'a>,
    token: Token<'a>,
    trivia: Trivia,
    end: Position,
}

impl<'a> Parser<'a> {
    fn bump(&mut self) -> Result<Token<'a>> {
        self.end = self.token.span.end;
        let next = next_significant(&mut self.lexer, self.end.line, &mut self.trivia)?;
        Ok(mem::replace(&mut self.token, next))
    }

    fn syntax(&self, message: &str) -> Error {
        Error::with_source(
            ErrorKind::Syntax(message.to_owned()),
            self.token.span,
            self.input,
        )
    }

    fn expected(&self, message: &str) -> Error {
        if self.token.kind == TokenKind::Eof {
            Error::with_source(ErrorKind::UnexpectedEof, self.token.span, self.input)
        } else {
            self.syntax(message)
        }
    }

    fn value(&mut self, token: Token<'a>, depth: usize) -> Result<(DocNode, Value)> {
        match token.kind {
            TokenKind::LBrace | TokenKind::LBracket if depth >= MAX_DEPTH => Err(
                Error::with_source(ErrorKind::DepthLimitExceeded, token.span, self.input),
            ),
            TokenKind::LBrace => {
                let (mut object, value) = self.members(depth + 1, None)?;
                object.trailing_trivia = mem::take(&mut self.trivia);
                object.span = Some(Span::new(token.span.start, self.bump()?.span.end));
                Ok((DocNode::Object(object), Value::Object(value)))
            }
            TokenKind::LBracket => self.array(token.span.start, depth + 1),
            _ => scalar(token, self.input),
        }
    }

    fn array(&mut self, start: Position, depth: usize) -> Result<(DocNode, Value)> {
        let mut array = DocArray::default();
        let mut values = Vec::new();
        while self.token.kind != TokenKind::RBracket {
            let leading_trivia = mem::take(&mut self.trivia);
            let first = self.bump()?;
            let start = first.span.start;
            let (value, semantic) = self.value(first, depth)?;
            let span = Some(Span::new(start, self.end));
            let trailing_comment = self.separator(&TokenKind::RBracket)?;
            array.elements.push(DocElement {
                leading_trivia,
                value,
                trailing_comment,
                span,
            });
            values.push(semantic);
        }
        array.trailing_trivia = mem::take(&mut self.trivia);
        array.span = Some(Span::new(start, self.bump()?.span.end));
        Ok((DocNode::Array(array), Value::Array(values)))
    }

    fn members(
        &mut self,
        depth: usize,
        mut first: Option<(Trivia, Token<'a>)>,
    ) -> Result<(DocObject, Object)> {
        let closing = if first.is_some() {
            TokenKind::Eof
        } else {
            TokenKind::RBrace
        };
        let mut object = DocObject::default();
        let mut values = Object::new();
        let mut scope = HashMap::new();
        while first.is_some() || self.token.kind != closing {
            let (leading_trivia, key) = match first.take() {
                Some(first) => first,
                None => (mem::take(&mut self.trivia), self.bump()?),
            };
            let start = key.span.start;
            let (path, post_colon_trivia, token) = self.member_head(key, depth)?;
            let (value, semantic) = self.value(token, depth + path.segments.len() - 1)?;
            insert_path(&mut scope, &mut values, &path, semantic, self.input)?;
            let span = Some(Span::new(start, self.end));
            let trailing_comment = self.separator(&closing)?;
            object.entries.push(DocEntry {
                leading_trivia,
                path,
                post_colon_trivia,
                value,
                trailing_comment,
                span,
            });
        }
        Ok((object, values))
    }

    fn member_head(
        &mut self,
        mut key: Token<'a>,
        depth: usize,
    ) -> Result<(KeyPath, Trivia, Token<'a>)> {
        let start = key.span.start;
        let mut segments = Vec::new();
        loop {
            let name = match key.kind {
                TokenKind::BareKey(name) => name.to_owned(),
                TokenKind::QuotedString(name) => name,
                TokenKind::Eof => {
                    return Err(Error::with_source(
                        ErrorKind::UnexpectedEof,
                        key.span,
                        self.input,
                    ));
                }
                _ => {
                    return Err(Error::with_source(
                        ErrorKind::Syntax("expected a key".into()),
                        key.span,
                        self.input,
                    ));
                }
            };
            segments.push(KeySegment::new(name, Some(key.span)));
            if self.token.kind != TokenKind::Dot {
                break;
            }
            if key.span.end.offset != self.token.span.start.offset {
                return Err(self.syntax("expected '.' immediately after key"));
            }
            if depth + segments.len() > MAX_DEPTH {
                return Err(Error::with_source(
                    ErrorKind::DepthLimitExceeded,
                    self.token.span,
                    self.input,
                ));
            }
            let dot = self.bump()?;
            if dot.span.end.offset != self.token.span.start.offset {
                return Err(self.syntax("expected a key immediately after '.'"));
            }
            key = self.bump()?;
        }
        if self.token.kind != TokenKind::Colon {
            return Err(self.expected("expected ':' after key path"));
        }
        let path = KeyPath::new(segments, Some(Span::new(start, key.span.end)));
        self.bump()?;
        let trivia = mem::take(&mut self.trivia);
        Ok((path, trivia, self.bump()?))
    }

    fn separator(&mut self, closing: &TokenKind<'a>) -> Result<Option<Comment>> {
        let line = self.end.line;
        if self.token.kind == TokenKind::Comma {
            self.bump()?;
        } else if self.token.kind != *closing {
            if *closing == TokenKind::RBracket {
                return Err(self.expected("expected ',' or ']' after array element"));
            }
            if self.token.span.start.line == line {
                return Err(self.expected("expected ',' or a line break between members"));
            }
        }
        Ok(self.trailing_comment(line))
    }

    fn trailing_comment(&mut self, line: usize) -> Option<Comment> {
        if let Some(TriviaItem::Comment(comment)) = self.trivia.items.first() {
            if comment.span?.start.line == line {
                let TriviaItem::Comment(comment) = self.trivia.items.remove(0) else {
                    unreachable!()
                };
                return Some(comment);
            }
        }
        None
    }
}

fn scalar(token: Token<'_>, input: &str) -> Result<(DocNode, Value)> {
    let span = Some(token.span);
    match token.kind {
        TokenKind::BareKey("null") => Ok((DocNode::Null { span }, Value::Null)),
        TokenKind::BareKey(key @ ("true" | "false")) => {
            let value = key == "true";
            Ok((DocNode::Bool { value, span }, Value::Bool(value)))
        }
        TokenKind::Number(value) => Ok((DocNode::Number { value, span }, Value::Number(value))),
        TokenKind::QuotedString(value) => Ok(string_value(value, StringStyle::Quoted, token.span)),
        TokenKind::BlockString(value) => Ok(string_value(value, StringStyle::Block, token.span)),
        TokenKind::Eof => Err(Error::with_source(
            ErrorKind::UnexpectedEof,
            token.span,
            input,
        )),
        _ => Err(Error::with_source(
            ErrorKind::Syntax("expected a value".into()),
            token.span,
            input,
        )),
    }
}

fn string_value(value: String, style: StringStyle, span: Span) -> (DocNode, Value) {
    let node = DocNode::String {
        value: value.clone(),
        style,
        span: Some(span),
    };
    (node, Value::String(value))
}

type Scope = HashMap<String, ScopeEntry>;

#[derive(Clone, Copy, PartialEq, Eq)]
enum ClosedKind {
    LeafValue,
    ExplicitObject,
}

impl ClosedKind {
    fn prefix_conflict(self, key: String) -> ErrorKind {
        match self {
            Self::LeafValue => ErrorKind::PathConflict { key },
            Self::ExplicitObject => ErrorKind::ReopenedExplicitObject { key },
        }
    }
}

enum ScopeEntry {
    Closed {
        kind: ClosedKind,
        span: Span,
    },
    Implicit {
        value_index: usize,
        first_span: Span,
        children: Scope,
    },
}

fn insert_path(
    mut scope: &mut Scope,
    mut object: &mut Object,
    path: &KeyPath,
    value: Value,
    input: &str,
) -> Result<()> {
    let (leaf, prefix) = path.segments.split_last().expect("non-empty parsed path");
    for segment in prefix {
        let span = segment.span.expect("parsed key");
        let entries = object.entries_mut();
        let entry = scope.entry(segment.name.clone()).or_insert_with(|| {
            let value_index = entries.len();
            entries.push((segment.name.clone(), Value::Object(Object::new())));
            ScopeEntry::Implicit {
                value_index,
                first_span: span,
                children: Scope::new(),
            }
        });
        match entry {
            ScopeEntry::Closed {
                kind,
                span: previous,
            } => {
                let error = kind.prefix_conflict(segment.name.clone());
                return Err(Error::with_source(error, span, input).with_related(*previous, input));
            }
            ScopeEntry::Implicit {
                value_index,
                children,
                ..
            } => {
                // Entries only append, so the index remains valid as siblings are added.
                let Value::Object(child) = &mut entries[*value_index].1 else {
                    unreachable!("implicit prefixes always denote objects")
                };
                object = child;
                scope = children;
            }
        }
    }

    let span = leaf.span.expect("parsed key");
    let kind = if matches!(value, Value::Object(_)) {
        ClosedKind::ExplicitObject
    } else {
        ClosedKind::LeafValue
    };
    match scope.entry(leaf.name.clone()) {
        Entry::Vacant(entry) => {
            entry.insert(ScopeEntry::Closed { kind, span });
            object.entries_mut().push((leaf.name.clone(), value));
            Ok(())
        }
        Entry::Occupied(entry) => {
            let key = leaf.name.clone();
            let (error, previous) = match *entry.get() {
                ScopeEntry::Closed { kind: prior, span } if prior == kind => {
                    (ErrorKind::DuplicateKey { key }, span)
                }
                ScopeEntry::Closed { span, .. } => (ErrorKind::PathConflict { key }, span),
                ScopeEntry::Implicit { first_span, .. } => (kind.prefix_conflict(key), first_span),
            };
            Err(Error::with_source(error, span, input).with_related(previous, input))
        }
    }
}
