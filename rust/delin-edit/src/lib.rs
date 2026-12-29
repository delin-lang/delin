//! Format- and comment-preserving syntax tree ([`Document`]) and canonical
//! idempotent formatter for **Delin** (`.dln`).
//!
//! `delin-edit` is the companion crate to [`delin`]:
//! - Use [`delin`] for pure static data parsing (`delin::parse(&str) -> Result<Value>`),
//!   value pretty-printing, RFC 8259 JSON conversion, and `serde`.
//! - Use `delin-edit` when you need to preserve `#` comments, intentional blank
//!   lines, folded dotted [`KeyPath`]s, `implicit_root`, and `\\` block string
//!   styles across `parse -> render` round-trips.

mod doc;
mod parser;
mod render;

pub use crate::doc::{
    Comment, DocArray, DocElement, DocEntry, DocNode, DocObject, Document, KeyPath, KeySegment,
    StringStyle, Trivia, TriviaItem,
};
pub use crate::render::{format_str, render_document};
pub use delin::{Error, ErrorKind, Number, Position, Result, Span, Value};

/// Parses a `.dln` document into a trivia- and path-folding-preserving [`Document`].
pub fn parse(input: &str) -> Result<Document> {
    parser::parse(input)
}
