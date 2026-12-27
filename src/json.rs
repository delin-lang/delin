//! Strict zero-dependency RFC 8259 JSON parser and compact/pretty emitters.

use std::collections::HashMap;
use std::fmt::Write;

use crate::error::{Error, ErrorKind, MAX_DEPTH, Position, Result, Span};
use crate::value::{Decimal, Number, Object, Value};

/// Parses a strict RFC 8259 JSON string into a Delin [`Value`].
///
/// Rejects Delin-only extensions (comments, bare keys, trailing commas, `\\`
/// block strings, implicit top-level objects) as well as duplicate keys within
/// the same JSON object, unpaired UTF-16 surrogates, unescaped `U+0000..=U+001F`
/// control characters, integers outside `i128`, floats overflowing finite `f64`,
/// and container nesting exceeding [`crate::error::MAX_DEPTH`] (`128`, returning
/// [`crate::error::ErrorKind::DepthLimitExceeded`]).
pub fn from_json_str(input: &str) -> Result<Value> {
    let mut parser = Parser {
        input,
        pos: Position::start(),
    };
    let value = parser.value(0)?;
    parser.whitespace();
    if parser.peek().is_some() {
        return Err(parser.unexpected());
    }
    Ok(value)
}

/// Emits a [`Value`] as compact single-line RFC 8259 JSON.
pub fn to_json_string(value: &Value) -> String {
    let mut out = String::new();
    push_value(&mut out, value, None);
    out
}

/// Emits a [`Value`] as 2-space pretty-printed RFC 8259 JSON.
pub fn to_json_string_pretty(value: &Value) -> String {
    let mut out = String::new();
    push_value(&mut out, value, Some(0));
    out
}

struct Parser<'a> {
    input: &'a str,
    pos: Position,
}

impl Parser<'_> {
    fn peek(&self) -> Option<char> {
        self.input[self.pos.offset..].chars().next()
    }

    fn bump(&mut self) -> Option<char> {
        let c = self.peek()?;
        self.pos.offset += c.len_utf8();
        if matches!(c, '\r' | '\n') {
            if c == '\r' && self.peek() == Some('\n') {
                self.pos.offset += 1;
            }
            self.pos.line += 1;
            self.pos.column = 1;
        } else {
            self.pos.column += 1;
        }
        Some(c)
    }

    fn whitespace(&mut self) {
        while matches!(self.peek(), Some(' ' | '\t' | '\r' | '\n')) {
            self.bump();
        }
    }

    fn take(&mut self, c: char) -> bool {
        if self.peek() != Some(c) {
            return false;
        }
        self.bump();
        true
    }

    fn expect(&mut self, c: char) -> Result<()> {
        if !self.take(c) {
            return Err(self.unexpected());
        }
        Ok(())
    }

    fn error(&self, start: Position, kind: ErrorKind) -> Error {
        Error::with_source(kind, Span::new(start, self.pos), self.input)
    }

    fn error_here(&mut self, kind: ErrorKind) -> Error {
        let start = self.pos;
        self.bump();
        self.error(start, kind)
    }

    fn unexpected(&mut self) -> Error {
        let kind = self
            .peek()
            .map_or(ErrorKind::UnexpectedEof, ErrorKind::UnexpectedChar);
        self.error_here(kind)
    }

    fn value(&mut self, depth: usize) -> Result<Value> {
        self.whitespace();
        match self.peek() {
            Some('{' | '[') if depth == MAX_DEPTH => {
                Err(self.error_here(ErrorKind::DepthLimitExceeded))
            }
            Some('{') => self.object(depth + 1),
            Some('[') => self.array(depth + 1),
            Some('"') => self.string().map(Value::String),
            Some('-' | '0'..='9') => self.number().map(Value::Number),
            Some('+' | '.') => Err(self.error_here(ErrorKind::InvalidNumber)),
            Some('n') => self.literal("null", Value::Null),
            Some('t') => self.literal("true", Value::Bool(true)),
            Some('f') => self.literal("false", Value::Bool(false)),
            _ => Err(self.unexpected()),
        }
    }

    fn literal(&mut self, text: &str, value: Value) -> Result<Value> {
        for c in text.chars() {
            self.expect(c)?;
        }
        Ok(value)
    }

    fn object(&mut self, depth: usize) -> Result<Value> {
        self.bump();
        self.whitespace();
        let mut entries = Vec::new();
        let mut keys = HashMap::new();
        if !self.take('}') {
            loop {
                let start = self.pos;
                let key = self.string()?;
                let span = Span::new(start, self.pos);
                if let Some(previous) = keys.insert(key.clone(), span) {
                    return Err(self
                        .error(start, ErrorKind::DuplicateKey { key })
                        .with_related(previous, self.input));
                }
                self.whitespace();
                self.expect(':')?;
                entries.push((key, self.value(depth)?));
                self.whitespace();
                if self.take('}') {
                    break;
                }
                self.expect(',')?;
                self.whitespace();
            }
        }
        Ok(Value::Object(Object::from_vec_unchecked(entries)))
    }

    fn array(&mut self, depth: usize) -> Result<Value> {
        self.bump();
        self.whitespace();
        let mut elements = Vec::new();
        if !self.take(']') {
            loop {
                elements.push(self.value(depth)?);
                self.whitespace();
                if self.take(']') {
                    break;
                }
                self.expect(',')?;
            }
        }
        Ok(Value::Array(elements))
    }

    fn string(&mut self) -> Result<String> {
        let start = self.pos;
        self.expect('"')?;
        let mut text = String::new();
        loop {
            let pos = self.pos;
            match self.bump() {
                Some('"') => return Ok(text),
                Some('\\') => text.push(self.escape(pos)?),
                Some(c @ '\0'..='\x1f') => return Err(self.error(pos, ErrorKind::ControlChar(c))),
                Some(c) => text.push(c),
                None => return Err(self.error(start, ErrorKind::UnterminatedString)),
            }
        }
    }

    fn escape(&mut self, start: Position) -> Result<char> {
        match self.bump() {
            Some(c @ ('"' | '\\' | '/')) => Ok(c),
            Some('b') => Ok('\x08'),
            Some('f') => Ok('\x0c'),
            Some('n') => Ok('\n'),
            Some('r') => Ok('\r'),
            Some('t') => Ok('\t'),
            Some('u') => {
                let mut code = self.hex_quad(start)?;
                if (0xd800..=0xdbff).contains(&code) {
                    if !self.take('\\') || !self.take('u') {
                        return Err(self.invalid_escape(start));
                    }
                    let low = self.hex_quad(start)?;
                    if !(0xdc00..=0xdfff).contains(&low) {
                        return Err(self.invalid_escape(start));
                    }
                    code = 0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00);
                }
                // A lone low surrogate is not a Unicode scalar.
                char::from_u32(code).ok_or_else(|| self.invalid_escape(start))
            }
            _ => Err(self.invalid_escape(start)),
        }
    }

    fn hex_quad(&mut self, start: Position) -> Result<u32> {
        let mut code = 0;
        for _ in 0..4 {
            let digit = self
                .bump()
                .and_then(|c| c.to_digit(16))
                .ok_or_else(|| self.invalid_escape(start))?;
            code = code * 16 + digit;
        }
        Ok(code)
    }

    fn invalid_escape(&self, start: Position) -> Error {
        let escape = &self.input[start.offset..self.pos.offset];
        self.error(start, ErrorKind::InvalidEscape(escape.to_owned()))
    }

    fn digits(&mut self, start: Position) -> Result<()> {
        let offset = self.pos.offset;
        while matches!(self.peek(), Some('0'..='9')) {
            self.bump();
        }
        if self.pos.offset == offset {
            return Err(self.error(start, ErrorKind::InvalidNumber));
        }
        Ok(())
    }

    fn number(&mut self) -> Result<Number> {
        let start = self.pos;
        self.take('-');
        let integer = self.pos.offset;
        self.digits(start)?;
        if self.pos.offset > integer + 1 && self.input.as_bytes()[integer] == b'0' {
            return Err(self.error(start, ErrorKind::InvalidNumber));
        }
        let fraction = self.take('.');
        if fraction {
            self.digits(start)?;
        }
        let exponent = self.take('e') || self.take('E');
        if exponent {
            if !self.take('+') {
                self.take('-');
            }
            self.digits(start)?;
        }
        if matches!(self.peek(), Some('.' | 'e' | 'E' | '+' | '-')) {
            self.bump();
            return Err(self.error(start, ErrorKind::InvalidNumber));
        }
        let text = &self.input[start.offset..self.pos.offset];
        let out_of_range = || self.error(start, ErrorKind::NumberOutOfRange);
        if fraction || exponent {
            let value = text.parse::<f64>().map_err(|_| out_of_range())?;
            if !value.is_finite() {
                return Err(out_of_range());
            }
            Ok(Number::Float(Decimal::try_from(value)?))
        } else {
            text.parse::<i128>()
                .map(Number::Int)
                .map_err(|_| out_of_range())
        }
    }
}

pub(crate) fn push_json_string(out: &mut String, s: &str) {
    out.push('"');
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\x08' => out.push_str("\\b"),
            '\x0c' => out.push_str("\\f"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            '\0'..='\x1f' => write!(out, "\\u{:04x}", c as u32).unwrap(),
            _ => out.push(c),
        }
    }
    out.push('"');
}

fn push_value(out: &mut String, value: &Value, indent: Option<usize>) {
    match value {
        Value::Null => out.push_str("null"),
        Value::Bool(b) => out.push_str(if *b { "true" } else { "false" }),
        Value::Number(n) => write!(out, "{n}").unwrap(),
        Value::String(s) => push_json_string(out, s),
        Value::Array(array) => {
            out.push('[');
            push_items(out, array.iter().map(|v| (None, v)), indent);
            out.push(']');
        }
        Value::Object(object) => {
            out.push('{');
            push_items(
                out,
                object.iter().map(|(k, v)| (Some(k.as_str()), v)),
                indent,
            );
            out.push('}');
        }
    }
}

fn push_items<'a>(
    out: &mut String,
    items: impl ExactSizeIterator<Item = (Option<&'a str>, &'a Value)>,
    indent: Option<usize>,
) {
    if items.len() == 0 {
        return;
    }
    let child_indent = indent.map(|n| n + 2);
    for (i, (key, value)) in items.enumerate() {
        if i > 0 {
            out.push(',');
        }
        if let Some(width) = child_indent {
            out.push('\n');
            out.extend(std::iter::repeat_n(' ', width));
        }
        if let Some(key) = key {
            push_json_string(out, key);
            out.push_str(if indent.is_some() { ": " } else { ":" });
        }
        push_value(out, value, child_indent);
    }
    if let Some(width) = indent {
        out.push('\n');
        out.extend(std::iter::repeat_n(' ', width));
    }
}
