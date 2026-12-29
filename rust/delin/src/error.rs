//! Source positions, spans, and diagnostic error formatting for Delin.

use std::fmt;

/// Maximum container and path-folding nesting depth accepted when parsing `.dln` or JSON.
pub const MAX_DEPTH: usize = 128;

/// Convenience `Result` alias defaulting the error type to [`Error`].
pub type Result<T, E = Error> = core::result::Result<T, E>;

/// A 1-based line/column source location paired with a 0-based UTF-8 byte offset.
///
/// Line numbers increment on `\n` (LF), `\r\n` (CRLF as a single line break),
/// or standalone `\r` (CR). Column numbers count 1-based Unicode scalar values
/// (`char`) from the start of the current line.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct Position {
    /// 0-based UTF-8 byte offset from the beginning of the source text.
    pub offset: usize,
    /// 1-based line number.
    pub line: usize,
    /// 1-based Unicode scalar (`char`) column number.
    pub column: usize,
}

impl Position {
    /// Creates a new [`Position`] from explicit coordinates.
    pub fn new(offset: usize, line: usize, column: usize) -> Self {
        Self {
            offset,
            line,
            column,
        }
    }

    /// Returns the start-of-file position (`offset: 0, line: 1, column: 1`).
    pub fn start() -> Self {
        Self::new(0, 1, 1)
    }
}

impl Default for Position {
    fn default() -> Self {
        Self::start()
    }
}

impl fmt::Display for Position {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}:{}", self.line, self.column)
    }
}

/// A half-open source span `[start, end)`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct Span {
    /// Inclusive start position.
    pub start: Position,
    /// Exclusive end position.
    pub end: Position,
}

impl Span {
    /// Creates a new [`Span`] spanning `[start, end)`.
    pub fn new(start: Position, end: Position) -> Self {
        Self { start, end }
    }

    /// Creates a zero-width [`Span`] at a single [`Position`].
    pub fn point(pos: Position) -> Self {
        Self::new(pos, pos)
    }

    /// Returns the convex hull covering both `self` and `other`.
    pub fn merge(self, other: Span) -> Span {
        Self {
            start: if self.start.offset <= other.start.offset {
                self.start
            } else {
                other.start
            },
            end: if self.end.offset >= other.end.offset {
                self.end
            } else {
                other.end
            },
        }
    }
}

impl Default for Span {
    fn default() -> Self {
        Self::point(Position::start())
    }
}

/// Categorized error conditions raised during `.dln` or JSON parsing,
/// formatting, or `serde` conversion.
#[derive(Debug, Clone, PartialEq, Eq)]
#[non_exhaustive]
pub enum ErrorKind {
    /// An unexpected character at the lexical level.
    UnexpectedChar(char),
    /// Input ended unexpectedly before a token or container finished.
    UnexpectedEof,
    /// A syntactic error (unexpected token, missing separator, unclosed delimiter, etc.).
    Syntax(String),
    /// An unterminated double-quoted string literal.
    UnterminatedString,
    /// An invalid escape sequence or unpaired UTF-16 surrogate in `"..."`.
    InvalidEscape(String),
    /// An unescaped forbidden control character (such as `U+0000..=U+001F` in `"..."`).
    ControlChar(char),
    /// A `\\` raw block string did not begin on its own line.
    InvalidBlockString,
    /// A malformed numeric literal.
    InvalidNumber,
    /// An integer overflowed `i128` or a floating-point literal overflowed finite `f64`.
    NumberOutOfRange,
    /// A floating-point value was `NaN` or infinite.
    NonFiniteFloat,
    /// A duplicate leaf key within the same lexical object scope.
    DuplicateKey {
        /// The colliding decoded key segment.
        key: String,
    },
    /// A key collided between a scalar/array value and an object path.
    PathConflict {
        /// The colliding decoded key segment.
        key: String,
    },
    /// An explicit `{ ... }` object was reopened via dotted path folding (or vice versa)
    /// within the same lexical scope.
    ReopenedExplicitObject {
        /// The colliding decoded key segment.
        key: String,
    },
    /// Container or folded-path nesting depth exceeded [`MAX_DEPTH`].
    DepthLimitExceeded,
    /// A map key during serialization was not a string.
    KeyMustBeString,
    /// A custom error message produced during `serde` serialization or deserialization.
    Custom(String),
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct SnippetLine {
    line_number: usize,
    line_text: String,
    caret_column: usize,
    caret_width: usize,
}

impl SnippetLine {
    fn new(source: &str, span: Span) -> Self {
        let mut start = span.start.offset.min(source.len());
        while !source.is_char_boundary(start) {
            start -= 1;
        }

        let mut line_number = 1;
        let mut line_start = 0;
        let line_end = loop {
            let Some(index) = source[line_start..].find(['\r', '\n']) else {
                break source.len();
            };
            let end = line_start + index;
            let next = end
                + if source[end..].starts_with("\r\n") {
                    2
                } else {
                    1
                };
            if start < next {
                break end;
            }
            line_start = next;
            line_number += 1;
        };

        let start = start.min(line_end);
        let mut end = span.end.offset.clamp(start, line_end);
        while !source.is_char_boundary(end) {
            end += 1;
        }
        Self {
            line_number,
            line_text: source[line_start..line_end].to_owned(),
            caret_column: source[line_start..start].chars().count() + 1,
            caret_width: source[start..end].chars().count().max(1),
        }
    }

    fn write_location(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let line = self.line_number;
        writeln!(f, " at {line}:{}", self.caret_column)?;
        writeln!(f, "{line} | {}", self.line_text)?;
        let width = line.ilog10() as usize + 1;
        write!(f, "{:width$} | ", "")?;
        for c in self.line_text.chars().take(self.caret_column - 1) {
            f.write_str(if c == '\t' { "\t" } else { " " })?;
        }
        for _ in 0..self.caret_width {
            f.write_str("^")?;
        }
        Ok(())
    }
}

/// A Delin parse, format, JSON, or `serde` diagnostic error.
///
/// When constructed with source text via [`Error::with_source`] or
/// [`Error::attach_source`], formatting with [`fmt::Display`] includes the
/// 1-based `line:column` location, offending source line snippet, and `^` caret
/// underline annotation.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Error(Box<ErrorInner>);

#[derive(Debug, Clone, PartialEq, Eq)]
struct ErrorInner {
    kind: ErrorKind,
    span: Option<Span>,
    related_span: Option<Span>,
    primary_snippet: Option<SnippetLine>,
    related_snippet: Option<SnippetLine>,
}

impl Error {
    /// Creates an [`Error`] with a [`Span`] and no attached source snippet yet.
    pub fn new(kind: ErrorKind, span: Span) -> Self {
        let mut error = Self::from_kind(kind);
        error.0.span = Some(span);
        error
    }

    /// Creates an [`Error`] and extracts the single-line caret snippet from `source`.
    pub fn with_source(kind: ErrorKind, span: Span, source: &str) -> Self {
        Self::new(kind, span).attach_source(source)
    }

    /// Creates a spanless [`Error`] from a structured [`ErrorKind`] (e.g. [`ErrorKind::NonFiniteFloat`]
    /// or [`ErrorKind::KeyMustBeString`] during programmatic conversion or `serde` serialization).
    pub fn from_kind(kind: ErrorKind) -> Self {
        Self(Box::new(ErrorInner {
            kind,
            span: None,
            related_span: None,
            primary_snippet: None,
            related_snippet: None,
        }))
    }

    /// Creates a spanless custom error (used by `serde` traits and value conversions).
    pub fn custom(msg: impl fmt::Display) -> Self {
        Self::from_kind(ErrorKind::Custom(msg.to_string()))
    }

    /// Attaches source snippet context extracted from `source` for existing spans.
    pub fn attach_source(mut self, source: &str) -> Self {
        let snippet = |span| SnippetLine::new(source, span);
        self.0.primary_snippet = self.0.span.map(snippet);
        self.0.related_snippet = self.0.related_span.map(snippet);
        self
    }

    /// Attaches a secondary related span (e.g. previous definition of a conflicting key)
    /// along with its snippet extracted from `source`.
    pub fn with_related(mut self, related: Span, source: &str) -> Self {
        self.0.related_span = Some(related);
        self.0.related_snippet = Some(SnippetLine::new(source, related));
        self
    }

    /// Returns the structured [`ErrorKind`].
    pub fn kind(&self) -> &ErrorKind {
        &self.0.kind
    }

    /// Returns the primary source [`Span`], if available.
    pub fn span(&self) -> Option<Span> {
        self.0.span
    }

    /// Returns the secondary related [`Span`] (such as an earlier conflicting key), if any.
    pub fn related_span(&self) -> Option<Span> {
        self.0.related_span
    }

    /// Returns the single-line human-readable error description without source snippets.
    pub fn message(&self) -> String {
        match &self.0.kind {
            ErrorKind::UnexpectedChar(c) => format!("unexpected character {c:?}"),
            ErrorKind::UnexpectedEof => "unexpected end of input".into(),
            ErrorKind::Syntax(msg) | ErrorKind::Custom(msg) => msg.replace(['\r', '\n'], " "),
            ErrorKind::UnterminatedString => "unterminated string".into(),
            ErrorKind::InvalidEscape(msg) => format!(
                "invalid escape sequence: {}",
                msg.replace(['\r', '\n'], " ")
            ),
            ErrorKind::ControlChar(c) => format!("unescaped control character U+{:04X}", *c as u32),
            ErrorKind::InvalidBlockString => "block string must start on its own line".into(),
            ErrorKind::InvalidNumber => "invalid number".into(),
            ErrorKind::NumberOutOfRange => "number out of range".into(),
            ErrorKind::NonFiniteFloat => "non-finite floating-point value".into(),
            ErrorKind::DuplicateKey { key } => format!("duplicate key {key:?}"),
            ErrorKind::PathConflict { key } => format!("path conflict at key {key:?}"),
            ErrorKind::ReopenedExplicitObject { key } => {
                format!("cannot reopen explicit object at key {key:?}")
            }
            ErrorKind::DepthLimitExceeded => {
                format!("maximum nesting depth of {MAX_DEPTH} exceeded")
            }
            ErrorKind::KeyMustBeString => "map key must be a string".into(),
        }
    }
}

impl From<ErrorKind> for Error {
    fn from(kind: ErrorKind) -> Self {
        Self::from_kind(kind)
    }
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.message())?;
        if let Some(snippet) = &self.0.primary_snippet {
            snippet.write_location(f)?;
        } else if let Some(span) = self.0.span {
            write!(f, " at {}", span.start)?;
        }
        if let Some(snippet) = &self.0.related_snippet {
            let note = match self.0.kind {
                ErrorKind::DuplicateKey { .. }
                | ErrorKind::PathConflict { .. }
                | ErrorKind::ReopenedExplicitObject { .. } => "previous definition here",
                _ => "related location",
            };
            write!(f, "\nnote: {note}")?;
            snippet.write_location(f)?;
        }
        Ok(())
    }
}

impl std::error::Error for Error {}
