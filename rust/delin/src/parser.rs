//! `O(N)` recursive-descent semantic parser for Delin (`.dln`) with
//! `HashMap`-accelerated per-scope lexical conflict detection.
//!
//! # Implementation Contract
//!
//! - Enforces every grammar production and normative rule in `spec/delin.abnf`
//!   in a single `O(N)` pass with zero external I/O and zero CST/trivia allocation.
//! - Uses `HashMap`-accelerated per-scope conflict tables distinguishing
//!   implicitly opened intermediate objects (`a.b: ...`), explicitly closed
//!   `{ ... }` objects (`a: { ... }`), and scalar/array leaf values (`a: 1`)
//!   within each lexical `{ ... }` or implicit root scope.
//! - Enforces [`crate::error::MAX_DEPTH`] (`128`) on nested containers and
//!   folded key paths, returning [`crate::error::ErrorKind::DepthLimitExceeded`]
//!   before overflowing the call stack.

use std::borrow::Cow;
use std::collections::HashMap;
use std::collections::hash_map::Entry;
use std::mem;
use std::str::FromStr;

use crate::error::{Error, ErrorKind, MAX_DEPTH, Position, Result, Span};
use crate::lexer::{Lexer, Token, TokenKind};
use crate::value::{Object, Value};

/// Parses a `.dln` document directly into its semantic [`Value`].
///
/// Runs in `O(N)` time with zero external I/O, enforcing all `spec/delin.abnf`
/// grammar rules, per-scope lexical conflict rules, and [`crate::error::MAX_DEPTH`].
pub fn parse(input: &str) -> Result<Value> {
    let mut lexer = Lexer::new(input);
    let mut next = next_significant(&mut lexer)?;
    if next.kind == TokenKind::Eof {
        return Ok(Value::Object(Object::new()));
    }

    let first = bump(&mut lexer, &mut next)?;
    if matches!(
        first.kind,
        TokenKind::BareKey(_) | TokenKind::QuotedString(_)
    ) {
        if next.kind == TokenKind::Colon
            || (next.kind == TokenKind::Dot && first.span.end.offset == next.span.start.offset)
        {
            return members(input, &mut lexer, &mut next, 1, Some(first)).map(Value::Object);
        }
        if matches!(first.kind, TokenKind::BareKey(key) if !matches!(key, "true" | "false" | "null"))
        {
            return Err(Error::with_source(
                ErrorKind::Syntax("expected '.' or ':' after key".into()),
                next.span,
                input,
            ));
        }
    }

    let (root, _) = value(input, &mut lexer, &mut next, first, 0)?;
    if next.kind != TokenKind::Eof {
        return Err(expected(input, &next, "expected end of document"));
    }
    Ok(root)
}

impl FromStr for Value {
    type Err = Error;

    fn from_str(s: &str) -> Result<Self> {
        parse(s)
    }
}

fn next_significant<'a>(lexer: &mut Lexer<'a>) -> Result<Token<'a>> {
    loop {
        let token = lexer.next_token()?;
        if !matches!(token.kind, TokenKind::Newline | TokenKind::Comment(_)) {
            return Ok(token);
        }
    }
}

fn bump<'a>(lexer: &mut Lexer<'a>, next: &mut Token<'a>) -> Result<Token<'a>> {
    Ok(mem::replace(next, next_significant(lexer)?))
}

fn expected(input: &str, token: &Token<'_>, message: &str) -> Error {
    let kind = match token.kind {
        TokenKind::Eof => ErrorKind::UnexpectedEof,
        _ => ErrorKind::Syntax(message.into()),
    };
    Error::with_source(kind, token.span, input)
}

// The end of the value excludes any line breaks skipped while reading ahead.
fn value<'a>(
    input: &str,
    lexer: &mut Lexer<'a>,
    next: &mut Token<'a>,
    first: Token<'a>,
    depth: usize,
) -> Result<(Value, Position)> {
    let mut end = first.span.end;
    let result = match first.kind {
        TokenKind::LBrace | TokenKind::LBracket if depth >= MAX_DEPTH => {
            return Err(Error::with_source(
                ErrorKind::DepthLimitExceeded,
                first.span,
                input,
            ));
        }
        TokenKind::LBrace => {
            let object = members(input, lexer, next, depth + 1, None)?;
            end = bump(lexer, next)?.span.end;
            Value::Object(object)
        }
        TokenKind::LBracket => {
            let mut elements = Vec::new();
            while next.kind != TokenKind::RBracket {
                let token = bump(lexer, next)?;
                elements.push(value(input, lexer, next, token, depth + 1)?.0);
                if next.kind == TokenKind::Comma {
                    bump(lexer, next)?;
                } else if next.kind != TokenKind::RBracket {
                    return Err(expected(
                        input,
                        next,
                        "expected ',' or ']' after array element",
                    ));
                }
            }
            end = bump(lexer, next)?.span.end;
            Value::Array(elements)
        }
        TokenKind::BareKey("null") => Value::Null,
        TokenKind::BareKey("true") => Value::Bool(true),
        TokenKind::BareKey("false") => Value::Bool(false),
        TokenKind::Number(n) => Value::Number(n),
        TokenKind::QuotedString(s) | TokenKind::BlockString(s) => Value::String(s),
        _ => return Err(expected(input, &first, "expected a value")),
    };
    Ok((result, end))
}

fn members<'a>(
    input: &str,
    lexer: &mut Lexer<'a>,
    next: &mut Token<'a>,
    depth: usize,
    mut first: Option<Token<'a>>,
) -> Result<Object> {
    let closing = if first.is_some() {
        TokenKind::Eof
    } else {
        TokenKind::RBrace
    };
    let mut scope = Scope::new();
    let mut segments = Vec::new();
    while first.is_some() || next.kind != closing {
        let mut key = match first.take() {
            Some(key) => key,
            None => bump(lexer, next)?,
        };
        segments.clear();
        loop {
            let name = match key.kind {
                TokenKind::BareKey(s) => Cow::Borrowed(s),
                TokenKind::QuotedString(s) => Cow::Owned(s),
                _ => return Err(expected(input, &key, "expected a key")),
            };
            segments.push((name, key.span));
            if next.kind != TokenKind::Dot {
                break;
            }
            if key.span.end.offset != next.span.start.offset {
                return Err(expected(input, next, "expected '.' immediately after key"));
            }
            if depth + segments.len() > MAX_DEPTH {
                return Err(Error::with_source(
                    ErrorKind::DepthLimitExceeded,
                    next.span,
                    input,
                ));
            }
            let dot = bump(lexer, next)?;
            if dot.span.end.offset != next.span.start.offset {
                return Err(Error::with_source(
                    ErrorKind::Syntax("expected a key immediately after '.'".into()),
                    next.span,
                    input,
                ));
            }
            key = bump(lexer, next)?;
        }
        if next.kind != TokenKind::Colon {
            return Err(expected(input, next, "expected ':' after key path"));
        }
        bump(lexer, next)?;
        let token = bump(lexer, next)?;
        let (member, end) = value(input, lexer, next, token, depth + segments.len() - 1)?;
        let path: Vec<_> = segments
            .iter()
            .map(|(s, span)| (s.as_ref(), *span))
            .collect();
        scope.insert_path(&path, member, input)?;

        if next.kind == TokenKind::Comma {
            bump(lexer, next)?;
        } else if next.kind != closing && next.span.start.line == end.line {
            return Err(expected(
                input,
                next,
                "expected ',' or a line break between members",
            ));
        }
    }
    Ok(scope.into_object())
}

type ScopeMap = HashMap<String, ScopeEntry>;

/// Internal per-scope lexical conflict tracker and owned [`Object`] builder
/// shared with `delin-edit` via `delin::__private::Scope`.
///
/// Owning the [`Object`] guarantees unique keys and valid internal value indices
/// by construction while preserving `O(N)` path insertion.
#[derive(Default)]
pub struct Scope {
    object: Object,
    entries: ScopeMap,
}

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
        children: ScopeMap,
    },
}

impl Scope {
    /// Creates an empty lexical conflict scope with an owned empty [`Object`].
    pub fn new() -> Self {
        Self::default()
    }

    /// Inserts `value` at a non-empty dotted `path` into the owned [`Object`]
    /// while enforcing per-scope uniqueness, path-conflict, and explicit-object
    /// reopening rules.
    pub fn insert_path(&mut self, path: &[(&str, Span)], value: Value, input: &str) -> Result<()> {
        let mut object = &mut self.object;
        let mut scope = &mut self.entries;
        let ((leaf_name, leaf_span), prefix) = path.split_last().expect("non-empty parsed path");
        for &(name, span) in prefix {
            let entries = object.entries_mut();
            let entry = scope.entry(name.to_owned()).or_insert_with(|| {
                let value_index = entries.len();
                entries.push((name.to_owned(), Value::Object(Object::new())));
                ScopeEntry::Implicit {
                    value_index,
                    first_span: span,
                    children: ScopeMap::new(),
                }
            });
            match entry {
                ScopeEntry::Closed {
                    kind,
                    span: previous,
                } => {
                    let error = kind.prefix_conflict(name.to_owned());
                    return Err(
                        Error::with_source(error, span, input).with_related(*previous, input)
                    );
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

        let kind = if matches!(value, Value::Object(_)) {
            ClosedKind::ExplicitObject
        } else {
            ClosedKind::LeafValue
        };
        match scope.entry((*leaf_name).to_owned()) {
            Entry::Vacant(entry) => {
                entry.insert(ScopeEntry::Closed {
                    kind,
                    span: *leaf_span,
                });
                object.entries_mut().push(((*leaf_name).to_owned(), value));
                Ok(())
            }
            Entry::Occupied(entry) => {
                let key = (*leaf_name).to_owned();
                let (error, previous) = match *entry.get() {
                    ScopeEntry::Closed { kind: prior, span } if prior == kind => {
                        (ErrorKind::DuplicateKey { key }, span)
                    }
                    ScopeEntry::Closed { span, .. } => (ErrorKind::PathConflict { key }, span),
                    ScopeEntry::Implicit { first_span, .. } => {
                        (kind.prefix_conflict(key), first_span)
                    }
                };
                Err(Error::with_source(error, *leaf_span, input).with_related(previous, input))
            }
        }
    }

    /// Consumes the scope and returns the validated [`Object`].
    pub fn into_object(self) -> Object {
        self.object
    }
}
