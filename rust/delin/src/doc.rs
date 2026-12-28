//! Trivia- and path-folding-preserving document tree ([`Document`], [`DocNode`], [`Trivia`]).
//!
//! # Trivia Attachment Rules
//!
//! - When `Document::is_implicit_root()` is `true`:
//!   - `Document::leading_trivia()` is empty and `Document::trailing_comment()` is `None`.
//!   - Blank lines and `#` comment lines before each top-level entry attach to
//!     that [`DocEntry::leading_trivia`].
//!   - Same-line `#` comments after an entry (or its optional `,`) attach to
//!     [`DocEntry::trailing_comment`].
//!   - Blank lines and `#` comments after the final top-level entry (or all
//!     trivia in a comment-only/empty document) attach to
//!     `Document::trailing_trivia()`.
//! - When `Document::is_implicit_root()` is `false`:
//!   - Blank lines and `#` comments before the root value attach to
//!     `Document::leading_trivia()`.
//!   - A same-line `#` comment immediately following the root value attaches to
//!     `Document::trailing_comment()`.
//!   - Subsequent blank lines and `#` comments up to `EOF` attach to
//!     `Document::trailing_trivia()`.
//! - Inside explicit `{ ... }` ([`DocObject`]) and `[ ... ]` ([`DocArray`])
//!   (as well as top-level entries):
//!   - Leading blank lines/comments before each entry or element attach to
//!     `leading_trivia`.
//!   - Comments appearing around `:` before an entry's value (such as
//!     `script: # note\n  \\...`) attach to [`DocEntry::post_colon_trivia`].
//!   - Same-line `#` comments on the value's closing line (or after a `,` on
//!     that **same** closing line, e.g. `1, # note`) attach to
//!     `trailing_comment` (note: a `\\` block string cannot have a same-line
//!     `#` comment because `\\` consumes to end of line).
//!   - When a `,` separator appears on a **separate** subsequent line (e.g.
//!     `1 # first\n  , # second\n  2` or `\\line\n  , # second\n  2`), any `#`
//!     comment on that separate `,` line attaches to the next item's
//!     `leading_trivia` (or to the container's / document's `trailing_trivia`
//!     if it is a trailing comma with no following item).
//!   - Remaining blank lines/comments before `}` or `]` attach to the
//!     container's `trailing_trivia`.

use crate::error::Span;
use crate::value::{Number, Value};

/// A `#` line comment preserved in a [`Document`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Comment {
    /// Raw text after the leading `#` character up to (and excluding) the line break.
    ///
    /// For example, `# hello` stores `text = " hello"`, `#` stores `text = ""`,
    /// and `### title` stores `text = "## title"`, so rendering `'#'` followed
    /// by `text` reproduces the original comment verbatim.
    pub text: String,
    /// Source span of the comment (including `#`), if parsed from text.
    pub span: Option<Span>,
}

impl Comment {
    /// Creates a new [`Comment`] with `text` (excluding the leading `#`).
    pub fn new(text: impl Into<String>, span: Option<Span>) -> Self {
        Self {
            text: text.into(),
            span,
        }
    }
}

/// A single vertical trivia item (either an intentional blank line or a `#` comment line).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TriviaItem {
    /// An empty/whitespace-only blank line separating visual blocks.
    BlankLine,
    /// A `#` comment line.
    Comment(Comment),
}

/// Ordered sequence of blank-line and `#` comment trivia attached to a document node.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Trivia {
    /// Sequence of vertical trivia items in source order.
    pub items: Vec<TriviaItem>,
}

impl Trivia {
    /// Creates an empty [`Trivia`] sequence.
    pub fn new() -> Self {
        Self::default()
    }

    /// Returns `true` if there are no trivia items.
    pub fn is_empty(&self) -> bool {
        self.items.is_empty()
    }

    /// Returns `true` if at least one [`TriviaItem::Comment`] is present.
    pub fn has_comments(&self) -> bool {
        self.items
            .iter()
            .any(|item| matches!(item, TriviaItem::Comment(_)))
    }

    /// Appends a [`TriviaItem::BlankLine`].
    pub fn push_blank_line(&mut self) {
        self.items.push(TriviaItem::BlankLine);
    }

    /// Appends a [`TriviaItem::Comment`].
    pub fn push_comment(&mut self, comment: Comment) {
        self.items.push(TriviaItem::Comment(comment));
    }
}

/// A single decoded segment in a dotted [`KeyPath`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct KeySegment {
    /// Decoded key name (e.g. `"server"`, `"$schema"`, `"a.b"`, `""`, `"200"`).
    pub name: String,
    /// Source span of this key segment, if parsed from text.
    pub span: Option<Span>,
}

impl KeySegment {
    /// Creates a [`KeySegment`] from its decoded string name.
    pub fn new(name: impl Into<String>, span: Option<Span>) -> Self {
        Self {
            name: name.into(),
            span,
        }
    }

    /// Returns `true` if `s` matches the Delin `bare-key` grammar
    /// `[A-Za-z_$][A-Za-z0-9_$-]*` and can therefore be rendered unquoted.
    pub fn is_valid_bare_key(s: &str) -> bool {
        let mut bytes = s.bytes();
        matches!(bytes.next(), Some(b'A'..=b'Z' | b'a'..=b'z' | b'_' | b'$'))
            && bytes.all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'$' | b'-'))
    }
}

/// A non-empty key path (`key *("." key)`) on a [`DocEntry`].
///
/// For example, `"a.b": 1` produces a 1-segment path `["a.b"]`, whereas
/// `a.b: 1` or `"a"."b": 1` produces a 2-segment folded path `["a", "b"]`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct KeyPath {
    /// Non-empty list of path segments in source order.
    pub segments: Vec<KeySegment>,
    /// Source span covering the entire path, if parsed from text.
    pub span: Option<Span>,
}

impl KeyPath {
    /// Creates a [`KeyPath`] from one or more [`KeySegment`]s.
    pub fn new(segments: Vec<KeySegment>, span: Option<Span>) -> Self {
        Self { segments, span }
    }

    /// Creates a 1-segment [`KeyPath`].
    pub fn single(name: impl Into<String>, span: Option<Span>) -> Self {
        Self::new(vec![KeySegment::new(name, span)], span)
    }

    /// Returns the path segments as a slice.
    pub fn as_segments(&self) -> &[KeySegment] {
        &self.segments
    }

    /// Returns the number of segments in the path.
    pub fn len(&self) -> usize {
        self.segments.len()
    }

    /// Returns `true` if `segments` is empty.
    pub fn is_empty(&self) -> bool {
        self.segments.is_empty()
    }
}

/// Syntactic string literal style recorded on [`DocNode::String`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default)]
pub enum StringStyle {
    /// Double-quoted RFC 8259 string (`"..."`).
    #[default]
    Quoted,
    /// Zig-style `\\` raw block string.
    Block,
}

/// A single syntactic `path : value` entry inside a [`DocObject`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DocEntry {
    /// Blank lines and `#` comments preceding `path`.
    pub leading_trivia: Trivia,
    /// Dotted or single-segment key path.
    pub path: KeyPath,
    /// `#` comments appearing around `:` before `value` (e.g. `script: # bash\n  \\...`).
    pub post_colon_trivia: Trivia,
    /// Syntactic value node.
    pub value: DocNode,
    /// End-of-line `#` comment on the closing line of `value` (or after a `,` on that same line).
    pub trailing_comment: Option<Comment>,
    /// Full source span of the entry, if parsed from text.
    pub span: Option<Span>,
}

/// A syntactic object container (`{ ... }` or implicit top-level object).
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct DocObject {
    /// Entries in source order, preserving folded `KeyPath`s.
    pub entries: Vec<DocEntry>,
    /// Blank lines and `#` comments after the last entry before `}` (empty for implicit root).
    pub trailing_trivia: Trivia,
    /// Source span of `{ ... }`, if parsed from text.
    pub span: Option<Span>,
}

impl DocObject {
    /// Creates an empty [`DocObject`].
    pub fn new() -> Self {
        Self::default()
    }

    /// Returns `true` if `entries` is empty.
    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    /// Returns `true` if this object (or any descendant) contains `#` comments.
    pub fn has_comments(&self) -> bool {
        self.trailing_trivia.has_comments()
            || self.entries.iter().any(|entry| {
                entry.leading_trivia.has_comments()
                    || entry.post_colon_trivia.has_comments()
                    || entry.trailing_comment.is_some()
                    || entry.value.has_comments()
            })
    }
}

/// A single syntactic element inside a [`DocArray`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DocElement {
    /// Blank lines and `#` comments preceding `value`.
    pub leading_trivia: Trivia,
    /// Syntactic value node.
    pub value: DocNode,
    /// End-of-line `#` comment on the closing line of `value` (or after a `,` on that same line).
    pub trailing_comment: Option<Comment>,
    /// Source span of the element, if parsed from text.
    pub span: Option<Span>,
}

/// A syntactic array container (`[ ... ]`).
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct DocArray {
    /// Elements in source order.
    pub elements: Vec<DocElement>,
    /// Blank lines and `#` comments after the last element before `]`.
    pub trailing_trivia: Trivia,
    /// Source span of `[ ... ]`, if parsed from text.
    pub span: Option<Span>,
}

impl DocArray {
    /// Creates an empty [`DocArray`].
    pub fn new() -> Self {
        Self::default()
    }

    /// Returns `true` if `elements` is empty.
    pub fn is_empty(&self) -> bool {
        self.elements.is_empty()
    }

    /// Returns `true` if this array (or any descendant) contains `#` comments.
    pub fn has_comments(&self) -> bool {
        self.trailing_trivia.has_comments()
            || self.elements.iter().any(|element| {
                element.leading_trivia.has_comments()
                    || element.trailing_comment.is_some()
                    || element.value.has_comments()
            })
    }
}

/// A trivia- and path-folding-preserving syntactic node within a [`Document`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DocNode {
    /// `null` literal.
    Null {
        /// Source span, if parsed from text.
        span: Option<Span>,
    },
    /// `true` or `false` literal.
    Bool {
        /// Boolean value.
        value: bool,
        /// Source span, if parsed from text.
        span: Option<Span>,
    },
    /// Numeric literal (`i128` integer or finite `Decimal` float).
    Number {
        /// Semantic number value.
        value: Number,
        /// Source span, if parsed from text.
        span: Option<Span>,
    },
    /// String literal (`"..."` or `\\` raw block string).
    String {
        /// Decoded UTF-8 string value.
        value: String,
        /// Original syntactic style (`Quoted` or `Block`).
        style: StringStyle,
        /// Source span, if parsed from text.
        span: Option<Span>,
    },
    /// `[ ... ]` array container.
    Array(DocArray),
    /// `{ ... }` or implicit top-level object container.
    Object(DocObject),
}

impl DocNode {
    /// Builds a comment-free [`DocNode`] tree from a semantic [`Value`].
    pub fn from_value(value: &Value) -> Self {
        match value {
            Value::Null => Self::Null { span: None },
            Value::Bool(value) => Self::Bool {
                value: *value,
                span: None,
            },
            Value::Number(value) => Self::Number {
                value: *value,
                span: None,
            },
            Value::String(value) => {
                let style = if value.contains('\n')
                    && value
                        .chars()
                        .all(|c| c == '\n' || c == '\t' || (c >= ' ' && c != '\x7f'))
                {
                    StringStyle::Block
                } else {
                    StringStyle::Quoted
                };
                Self::String {
                    value: value.clone(),
                    style,
                    span: None,
                }
            }
            Value::Array(array) => Self::Array(DocArray {
                elements: array
                    .iter()
                    .map(|value| DocElement {
                        leading_trivia: Trivia::new(),
                        value: Self::from_value(value),
                        trailing_comment: None,
                        span: None,
                    })
                    .collect(),
                ..DocArray::default()
            }),
            Value::Object(object) => Self::Object(DocObject {
                entries: object
                    .iter()
                    .map(|(key, value)| DocEntry {
                        leading_trivia: Trivia::new(),
                        path: KeyPath::single(key, None),
                        post_colon_trivia: Trivia::new(),
                        value: Self::from_value(value),
                        trailing_comment: None,
                        span: None,
                    })
                    .collect(),
                ..DocObject::default()
            }),
        }
    }

    /// Returns the source [`Span`] of this node, if parsed from text.
    pub fn span(&self) -> Option<Span> {
        match self {
            Self::Null { span }
            | Self::Bool { span, .. }
            | Self::Number { span, .. }
            | Self::String { span, .. } => *span,
            Self::Array(array) => array.span,
            Self::Object(object) => object.span,
        }
    }

    /// Returns `true` if this node or any of its descendants carries any `#` comment.
    pub fn has_comments(&self) -> bool {
        match self {
            Self::Array(array) => array.has_comments(),
            Self::Object(object) => object.has_comments(),
            _ => false,
        }
    }
}

/// A parsed or constructed Delin document pairing its trivia-preserving syntactic
/// tree ([`DocNode`]) with its folded semantic [`Value`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Document {
    value: Value,
    root: DocNode,
    implicit_root: bool,
    leading_trivia: Trivia,
    trailing_comment: Option<Comment>,
    trailing_trivia: Trivia,
}

impl Document {
    /// Crate-internal constructor used by [`crate::parser::parse`] once `root`
    /// and `value` have been validated in a single `O(N)` pass.
    pub(crate) fn from_parsed(
        value: Value,
        root: DocNode,
        implicit_root: bool,
        leading_trivia: Trivia,
        trailing_comment: Option<Comment>,
        trailing_trivia: Trivia,
    ) -> Self {
        Self {
            value,
            root,
            implicit_root,
            leading_trivia,
            trailing_comment,
            trailing_trivia,
        }
    }

    /// Constructs a comment-free [`Document`] from a semantic [`Value`].
    ///
    /// Non-empty [`Value::Object`] roots use idiomatic implicit top-level object
    /// layout (`implicit_root = true`); empty objects (`{}`) and non-object roots
    /// use `implicit_root = false`.
    pub fn from_value(value: Value) -> Self {
        let implicit_root = matches!(&value, Value::Object(object) if !object.is_empty());
        let root = DocNode::from_value(&value);
        Self::from_parsed(
            value,
            root,
            implicit_root,
            Trivia::new(),
            None,
            Trivia::new(),
        )
    }

    /// Returns a shared reference to the document's semantic [`Value`] in `O(1)` time.
    pub fn value(&self) -> &Value {
        &self.value
    }

    /// Consumes the document and extracts its semantic [`Value`] directly without
    /// cloning or re-folding (`O(1)` value extraction, excluding CST/trivia drop).
    pub fn into_value(self) -> Value {
        self.value
    }

    /// Returns the syntactic root [`DocNode`].
    pub fn root(&self) -> &DocNode {
        &self.root
    }

    /// Returns `true` if the root object omitted outer `{ ... }` braces.
    pub fn is_implicit_root(&self) -> bool {
        self.implicit_root
    }

    /// Returns leading blank-line and `#` comment trivia before an explicit root value.
    pub fn leading_trivia(&self) -> &Trivia {
        &self.leading_trivia
    }

    /// Returns any end-of-line `#` comment on the final line of an explicit root value.
    pub fn trailing_comment(&self) -> Option<&Comment> {
        self.trailing_comment.as_ref()
    }

    /// Returns trailing blank-line and `#` comment trivia preceding `EOF`.
    pub fn trailing_trivia(&self) -> &Trivia {
        &self.trailing_trivia
    }

    /// Returns `true` if any `#` comment exists anywhere in the document.
    pub fn has_comments(&self) -> bool {
        self.leading_trivia.has_comments()
            || self.trailing_comment.is_some()
            || self.trailing_trivia.has_comments()
            || self.root.has_comments()
    }
}

impl From<Value> for Document {
    fn from(value: Value) -> Self {
        Self::from_value(value)
    }
}

impl From<Document> for Value {
    fn from(doc: Document) -> Self {
        doc.into_value()
    }
}
