//! Single-pass `O(N)` lexer for Delin (`.dln`).
//!
//! Emits structural punctuation, bare keys (including `true`, `false`, `null`),
//! decoded RFC 8259 double-quoted strings (with UTF-16 surrogate pair decoding),
//! line-start validated Zig-style `\\` raw block strings, RFC 8259 numbers
//! (`i128` vs finite `Decimal`), `#` comments, line breaks, and `Eof` with exact
//! [`Span`]s.

use crate::error::{Error, ErrorKind, Position, Result, Span};
use crate::value::{Decimal, Number};

/// Lexical token kinds produced by [`Lexer`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum TokenKind<'a> {
    /// `{`
    LBrace,
    /// `}`
    RBrace,
    /// `[`
    LBracket,
    /// `]`
    RBracket,
    /// `:`
    Colon,
    /// `,`
    Comma,
    /// `.`
    Dot,
    /// Bare identifier matching `[A-Za-z_$][A-Za-z0-9_$-]*` (including `"true"`, `"false"`, `"null"`).
    BareKey(&'a str),
    /// Decoded RFC 8259 double-quoted string (`"..."`).
    QuotedString(String),
    /// Decoded contiguous `\\` raw block string lines joined with `\n`.
    BlockString(String),
    /// Validated RFC 8259 number (`Number::Int(i128)` or `Number::Float(Decimal)`).
    Number(Number),
    /// `#` line comment text (excluding the leading `#` and trailing line break).
    Comment(&'a str),
    /// Single line break (`\n`, `\r\n`, or standalone `\r`).
    Newline,
    /// End of input.
    Eof,
}

/// A lexical token paired with its half-open [`Span`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Token<'a> {
    pub(crate) kind: TokenKind<'a>,
    pub(crate) span: Span,
}

/// Streaming single-pass `O(N)` lexer over a UTF-8 `.dln` source slice.
#[derive(Debug, Clone)]
pub(crate) struct Lexer<'a> {
    source: &'a str,
    pos: Position,
    at_line_start: bool,
}

impl<'a> Lexer<'a> {
    /// Creates a new [`Lexer`] positioned at `BOF` (`line: 1, column: 1, offset: 0`).
    pub(crate) fn new(source: &'a str) -> Self {
        Self {
            source,
            pos: Position::start(),
            at_line_start: true,
        }
    }

    /// Scans and returns the next [`Token`], returning [`TokenKind::Eof`] once exhausted.
    pub(crate) fn next_token(&mut self) -> Result<Token<'a>> {
        self.skip_hws();
        let start = self.pos;
        let Some(ch) = self.bump() else {
            return Ok(Token {
                kind: TokenKind::Eof,
                span: Span::point(start),
            });
        };
        let kind = match ch {
            '\n' | '\r' => {
                self.finish_newline(ch);
                TokenKind::Newline
            }
            '{' => TokenKind::LBrace,
            '}' => TokenKind::RBrace,
            '[' => TokenKind::LBracket,
            ']' => TokenKind::RBracket,
            ':' => TokenKind::Colon,
            ',' => TokenKind::Comma,
            '.' if !matches!(self.peek(), Some('0'..='9')) => TokenKind::Dot,
            '#' => TokenKind::Comment(self.line_text()?),
            'a'..='z' | 'A'..='Z' | '_' | '$' => {
                while self.peek().is_some_and(is_key_char) {
                    self.bump();
                }
                TokenKind::BareKey(&self.source[start.offset..self.pos.offset])
            }
            '"' => TokenKind::QuotedString(self.quoted_string(start)?),
            '\\' if self.eat('\\') => {
                if !self.at_line_start {
                    return Err(self.error(ErrorKind::InvalidBlockString, start));
                }
                TokenKind::BlockString(self.block_string()?)
            }
            '-' | '+' | '.' | '0'..='9' => TokenKind::Number(self.number(start, ch)?),
            _ => return Err(self.error(ErrorKind::UnexpectedChar(ch), start)),
        };
        self.at_line_start = matches!(kind, TokenKind::Newline);
        Ok(Token {
            kind,
            span: Span::new(start, self.pos),
        })
    }

    fn error(&self, kind: ErrorKind, start: Position) -> Error {
        Error::with_source(kind, Span::new(start, self.pos), self.source)
    }

    fn rest(&self) -> &'a str {
        &self.source[self.pos.offset..]
    }

    fn peek(&self) -> Option<char> {
        self.rest().chars().next()
    }

    fn bump(&mut self) -> Option<char> {
        let ch = self.peek()?;
        self.pos.offset += ch.len_utf8();
        if matches!(ch, '\r' | '\n') {
            self.pos.line += 1;
            self.pos.column = 1;
        } else {
            self.pos.column += 1;
        }
        Some(ch)
    }

    fn eat(&mut self, ch: char) -> bool {
        if self.peek() != Some(ch) {
            return false;
        }
        self.bump();
        true
    }

    fn skip_hws(&mut self) {
        while matches!(self.peek(), Some(' ' | '\t')) {
            self.bump();
        }
    }

    fn finish_newline(&mut self, first: char) {
        if first == '\r' && self.rest().starts_with('\n') {
            self.pos.offset += 1;
        }
    }

    fn line_text(&mut self) -> Result<&'a str> {
        let start = self.pos.offset;
        while let Some(ch) = self.peek() {
            if matches!(ch, '\r' | '\n') {
                break;
            }
            let pos = self.pos;
            self.bump();
            if ch.is_ascii_control() && ch != '\t' {
                return Err(self.error(ErrorKind::ControlChar(ch), pos));
            }
        }
        Ok(&self.source[start..self.pos.offset])
    }

    fn block_string(&mut self) -> Result<String> {
        let mut text = self.line_text()?.to_owned();
        while let Some(ch) = self.peek() {
            // Commit the line break and indentation only for a continuation.
            let mut next = self.clone();
            next.bump();
            next.finish_newline(ch);
            next.skip_hws();
            if !next.eat('\\') || !next.eat('\\') {
                break;
            }
            self.pos = next.pos;
            text.push('\n');
            text.push_str(self.line_text()?);
        }
        Ok(text)
    }

    fn quoted_string(&mut self, start: Position) -> Result<String> {
        let mut text = String::new();
        loop {
            let pos = self.pos;
            match self.bump() {
                Some('"') => return Ok(text),
                Some('\\') => text.push(self.escape(start, pos)?),
                Some(ch @ '\x00'..='\x1f') => {
                    return Err(self.error(ErrorKind::ControlChar(ch), pos));
                }
                Some(ch) => text.push(ch),
                None => return Err(self.error(ErrorKind::UnterminatedString, start)),
            }
        }
    }

    fn escape(&mut self, string_start: Position, start: Position) -> Result<char> {
        match self.bump() {
            Some(ch @ ('"' | '\\' | '/')) => Ok(ch),
            Some('b') => Ok('\x08'),
            Some('f') => Ok('\x0c'),
            Some('n') => Ok('\n'),
            Some('r') => Ok('\r'),
            Some('t') => Ok('\t'),
            Some('u') => {
                let high = self.hex_quad(start)?;
                if let Some(ch) = char::from_u32(high) {
                    return Ok(ch);
                }
                if high >= 0xdc00 || !self.rest().starts_with("\\u") {
                    return Err(self.invalid_escape(start));
                }
                let second = self.pos;
                self.bump();
                self.bump();
                let low = self.hex_quad(second)?;
                if !(0xdc00..=0xdfff).contains(&low) {
                    return Err(self.invalid_escape(start));
                }
                let scalar = 0x10000 + ((high - 0xd800) << 10) + (low - 0xdc00);
                Ok(char::from_u32(scalar).expect("paired UTF-16 surrogates"))
            }
            Some(_) => Err(self.invalid_escape(start)),
            None => Err(self.error(ErrorKind::UnterminatedString, string_start)),
        }
    }

    fn hex_quad(&mut self, start: Position) -> Result<u32> {
        let mut value = 0;
        for _ in 0..4 {
            if matches!(self.peek(), None | Some('"')) {
                return Err(self.invalid_escape(start));
            }
            let Some(digit) = self.bump().and_then(|ch| ch.to_digit(16)) else {
                return Err(self.invalid_escape(start));
            };
            value = value * 16 + digit;
        }
        Ok(value)
    }

    fn invalid_escape(&self, start: Position) -> Error {
        let sequence = &self.source[start.offset..self.pos.offset];
        self.error(ErrorKind::InvalidEscape(sequence.to_owned()), start)
    }

    fn digits(&mut self) -> bool {
        let start = self.pos.offset;
        while matches!(self.peek(), Some('0'..='9')) {
            self.bump();
        }
        self.pos.offset != start
    }

    fn number(&mut self, start: Position, first: char) -> Result<Number> {
        let integer_start = start.offset + usize::from(first == '-');
        self.digits();
        let integer = &self.source[integer_start..self.pos.offset];
        let mut valid = matches!(integer.as_bytes(), b"0" | [b'1'..=b'9', ..]);
        let fraction = self.eat('.');
        if fraction {
            valid &= self.digits();
        }
        let exponent = self.eat('e') || self.eat('E');
        if exponent {
            if !self.eat('-') {
                self.eat('+');
            }
            valid &= self.digits();
        }
        // Include a malformed suffix in the diagnostic, leaving delimiters alone.
        while self
            .peek()
            .is_some_and(|ch| is_key_char(ch) || matches!(ch, '.' | '+'))
        {
            valid = false;
            self.bump();
        }
        if !valid {
            return Err(self.error(ErrorKind::InvalidNumber, start));
        }
        let literal = &self.source[start.offset..self.pos.offset];
        let number = if fraction || exponent {
            literal
                .parse()
                .ok()
                .and_then(Decimal::new)
                .map(Number::Float)
        } else {
            literal.parse().ok().map(Number::Int)
        };
        number.ok_or_else(|| self.error(ErrorKind::NumberOutOfRange, start))
    }
}

fn is_key_char(ch: char) -> bool {
    ch.is_ascii_alphanumeric() || matches!(ch, '_' | '$' | '-')
}
