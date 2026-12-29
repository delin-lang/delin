//! Canonical, idempotent `.dln` renderer for [`Document`] and [`Value`].
//!
//! # Formatting Rules
//!
//! 1. **Idempotency**: formatting any valid `.dln` document twice yields
//!    byte-for-byte identical output, and re-parsing recovers an equal semantic
//!    [`Value`].
//! 2. **Trivia & Path Folding**: [`render_document`] preserves all `#` comments,
//!    intentional blank lines (collapsing runs of blank lines to at most one),
//!    `implicit_root`, and folded dotted [`crate::doc::KeyPath`]s.
//! 3. **Keys**: segments matching `[A-Za-z_$][A-Za-z0-9_$-]*` render as bare
//!    keys; all other segments render as RFC 8259 double-quoted strings.
//! 4. **Inline Containers**: explicit objects and arrays render on one line
//!    when they fit within 80 columns, have no internal comments or blank
//!    lines, and contain only inline scalars or empty containers. Objects
//!    may also contain flat inline arrays and up to one level of nested flat
//!    objects. Implicit root objects always render entries line-by-line
//!    without outer `{}`.
//! 5. **`\\` Block Strings**:
//!    - Strings containing `\n` whose characters consist solely of `\n`, `\t`,
//!      and printable UTF-8 (`U+0020..=U+007E`, `U+0080..=U+10FFFF`, excluding
//!      `\r` and control characters) render as indented `\\` raw block strings
//!      (and 1-line printable [`crate::doc::StringStyle::Block`] nodes in
//!      [`Document`] also preserve `\\` style), **except** when the enclosing
//!      [`crate::doc::DocEntry`], [`crate::doc::DocElement`], or root
//!      [`Document`] carries an attached same-line `trailing_comment`, in which
//!      case the string remains double-quoted `"..."` so the `#` comment is
//!      never swallowed into raw `\\` line content.
//!    - Nothing is **ever** emitted on the same line after a `\\` block-string
//!      line: closing `}` or `]` delimiters and any array `,` separator always
//!      appear on the next line aligned with container/element indentation.
//! 6. **Hugged Object Arrays**: arrays with empty internal trivia (no comments
//!    and no blank lines on the outer [`crate::doc::DocArray`] /
//!    [`crate::doc::DocElement`]s) whose elements are all multiline objects
//!    format with hugged brackets (`[{\n  ...\n}, {\n  ...\n}]`).

use std::fmt::{self, Write};

use crate::doc::{
    Comment, DocArray, DocNode, DocObject, Document, KeyPath, KeySegment, StringStyle, TriviaItem,
};
use crate::error::Result;
use crate::json::push_json_string;
use crate::value::Value;

const MAX_INLINE_WIDTH: usize = 80;

/// Renders a [`Document`] into canonical `.dln` text while preserving comments,
/// `implicit_root`, and folded key paths.
pub fn render_document(doc: &Document) -> String {
    let mut out = String::new();
    if doc.is_implicit_root() {
        let DocNode::Object(obj) = doc.root() else {
            unreachable!("implicit roots are objects")
        };
        if obj.entries.is_empty()
            && obj.trailing_trivia.is_empty()
            && !doc.trailing_trivia().has_comments()
        {
            return out;
        }
        push_entries(&mut out, obj, 0);
    } else {
        push_trivia(&mut out, &doc.leading_trivia().items, 0);
        let comment = doc.trailing_comment();
        if let Some(s) = block_string(doc.root(), comment.is_some()) {
            push_block(&mut out, s, 0);
        } else {
            push_node(&mut out, doc.root(), 0, 0);
            push_comment(&mut out, comment);
        }
        out.push('\n');
    }
    push_trivia(&mut out, &doc.trailing_trivia().items, 0);
    out
}

/// Renders a semantic [`Value`] into idiomatic canonical `.dln` text.
///
/// Rendering is infallible. To round-trip through [`crate::parse`], caller-constructed
/// [`Value`]s must stay within [`crate::error::MAX_DEPTH`] (128 nested containers).
pub fn render_value(value: &Value) -> String {
    render_document(&Document::from_value(value.clone()))
}

/// Parses `input` as `.dln` and renders it into canonical `.dln` text.
pub fn format_str(input: &str) -> Result<String> {
    let doc = crate::parser::parse(input)?;
    Ok(render_document(&doc))
}

impl fmt::Display for Document {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&render_document(self))
    }
}

impl fmt::Display for Value {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&render_value(self))
    }
}

fn spaces(out: &mut String, width: usize) {
    out.extend(std::iter::repeat_n(' ', width));
}

fn push_trivia(out: &mut String, items: &[TriviaItem], indent: usize) {
    let mut blank = false;
    for item in items {
        match item {
            TriviaItem::BlankLine => {
                if !blank {
                    out.push('\n');
                }
                blank = true;
            }
            TriviaItem::Comment(c) => {
                spaces(out, indent);
                out.push('#');
                push_comment_text(out, &c.text);
                out.push('\n');
                blank = false;
            }
        }
    }
}

fn push_comment_text(out: &mut String, text: &str) {
    // A trailing CR would otherwise combine with the formatter's LF.
    let mut parts = text.split('\r');
    out.push_str(parts.next().unwrap_or_default());
    for part in parts {
        out.push(' ');
        out.push_str(part);
    }
}

fn push_comment(out: &mut String, comment: Option<&Comment>) {
    if let Some(c) = comment {
        out.push_str(" #");
        push_comment_text(out, &c.text);
    }
}

fn push_path(out: &mut String, path: &KeyPath) {
    for (i, segment) in path.as_segments().iter().enumerate() {
        if i > 0 {
            out.push('.');
        }
        if KeySegment::is_valid_bare_key(&segment.name) {
            out.push_str(&segment.name);
        } else {
            push_json_string(out, &segment.name);
        }
    }
}

fn should_render_as_block_string(s: &str, style: StringStyle, has_trailing_comment: bool) -> bool {
    !has_trailing_comment
        && (style == StringStyle::Block || s.contains('\n'))
        && s.chars()
            .all(|c| c == '\n' || c == '\t' || (c >= ' ' && c != '\x7f'))
}

fn block_string(node: &DocNode, has_trailing_comment: bool) -> Option<&str> {
    match node {
        DocNode::String { value, style, .. }
            if should_render_as_block_string(value, *style, has_trailing_comment) =>
        {
            Some(value)
        }
        _ => None,
    }
}

fn push_block(out: &mut String, s: &str, indent: usize) {
    for (i, line) in s.split('\n').enumerate() {
        if i > 0 {
            out.push('\n');
        }
        spaces(out, indent);
        out.push_str("\\\\");
        out.push_str(line);
    }
}

fn push_entries(out: &mut String, obj: &DocObject, indent: usize) {
    for entry in &obj.entries {
        push_trivia(out, &entry.leading_trivia.items, indent);
        spaces(out, indent);
        let start = out.len();
        push_path(out, &entry.path);
        out.push(':');

        let trivia = entry.post_colon_trivia.items.as_slice();
        let block = block_string(&entry.value, entry.trailing_comment.is_some());
        if !trivia.is_empty() || block.is_some() {
            let rest = match trivia {
                [TriviaItem::Comment(c), rest @ ..] => {
                    push_comment(out, Some(c));
                    rest
                }
                _ => trivia,
            };
            out.push('\n');
            push_trivia(out, rest, indent + 2);
            if let Some(s) = block {
                push_block(out, s, indent + 2);
            } else {
                spaces(out, indent + 2);
                push_node(out, &entry.value, indent + 2, indent + 2);
            }
        } else {
            out.push(' ');
            let prefix = indent + out[start..].chars().count();
            push_node(out, &entry.value, indent, prefix);
        }
        push_comment(out, entry.trailing_comment.as_ref());
        out.push('\n');
    }
    push_trivia(out, &obj.trailing_trivia.items, indent);
}

// Callers handle raw block lines separately, since they consume the rest of a line.
fn push_leaf(out: &mut String, node: &DocNode) -> bool {
    match node {
        DocNode::Null { .. } => out.push_str("null"),
        DocNode::Bool { value, .. } => out.push_str(if *value { "true" } else { "false" }),
        DocNode::Number { value, .. } => write!(out, "{value}").unwrap(),
        DocNode::String { value, .. } => push_json_string(out, value),
        DocNode::Object(obj) if obj.entries.is_empty() && obj.trailing_trivia.is_empty() => {
            out.push_str("{}");
        }
        DocNode::Array(arr) if arr.elements.is_empty() && arr.trailing_trivia.is_empty() => {
            out.push_str("[]");
        }
        _ => return false,
    }
    true
}

fn inline_object(obj: &DocObject, prefix: usize, allow_nested_object: bool) -> Option<String> {
    if !obj.trailing_trivia.is_empty() {
        return None;
    }
    let mut line = String::from("{ ");
    for (i, entry) in obj.entries.iter().enumerate() {
        if !entry.leading_trivia.is_empty()
            || !entry.post_colon_trivia.is_empty()
            || entry.trailing_comment.is_some()
            || block_string(&entry.value, false).is_some()
        {
            return None;
        }
        if i > 0 {
            line.push_str(", ");
        }
        push_path(&mut line, &entry.path);
        line.push_str(": ");
        if push_leaf(&mut line, &entry.value) {
            continue;
        }
        match &entry.value {
            DocNode::Array(arr) => line.push_str(&inline_array(arr, 0)?),
            DocNode::Object(inner) if allow_nested_object => {
                line.push_str(&inline_object(inner, 0, false)?);
            }
            _ => return None,
        }
    }
    line.push_str(" }");
    (prefix + line.chars().count() <= MAX_INLINE_WIDTH).then_some(line)
}

fn has_array_trivia(arr: &DocArray) -> bool {
    !arr.trailing_trivia.is_empty()
        || arr
            .elements
            .iter()
            .any(|elem| !elem.leading_trivia.is_empty() || elem.trailing_comment.is_some())
}

fn inline_array(arr: &DocArray, prefix: usize) -> Option<String> {
    if has_array_trivia(arr) {
        return None;
    }
    let mut line = String::from("[");
    for (i, elem) in arr.elements.iter().enumerate() {
        if i > 0 {
            line.push_str(", ");
        }
        if block_string(&elem.value, false).is_some() || !push_leaf(&mut line, &elem.value) {
            return None;
        }
    }
    line.push(']');
    (prefix + line.chars().count() <= MAX_INLINE_WIDTH).then_some(line)
}

fn push_node(out: &mut String, node: &DocNode, indent: usize, prefix: usize) {
    if push_leaf(out, node) {
        return;
    }
    match node {
        DocNode::Object(obj) => {
            if let Some(line) = inline_object(obj, prefix, true) {
                out.push_str(&line);
            } else {
                out.push_str("{\n");
                push_entries(out, obj, indent + 2);
                spaces(out, indent);
                out.push('}');
            }
        }
        DocNode::Array(arr) => {
            if let Some(line) = inline_array(arr, prefix) {
                out.push_str(&line);
            } else {
                push_multiline_array(out, arr, indent);
            }
        }
        _ => unreachable!("scalars are leaves"),
    }
}

fn push_multiline_array(out: &mut String, arr: &DocArray, indent: usize) {
    let elem_indent = indent + 2;
    // Decide using the width each object would have in a regular multiline array.
    let hug = !has_array_trivia(arr)
        && arr.elements.iter().all(|elem| {
            matches!(&elem.value, DocNode::Object(obj)
            if !obj.entries.is_empty() && inline_object(obj, elem_indent, true).is_none())
        });
    if hug {
        out.push_str("[{");
        for (i, elem) in arr.elements.iter().enumerate() {
            if i > 0 {
                out.push_str("}, {");
            }
            out.push('\n');
            if let DocNode::Object(obj) = &elem.value {
                push_entries(out, obj, elem_indent);
            }
            spaces(out, indent);
        }
        out.push_str("}]");
        return;
    }

    out.push_str("[\n");
    for (i, elem) in arr.elements.iter().enumerate() {
        push_trivia(out, &elem.leading_trivia.items, elem_indent);
        if let Some(s) = block_string(&elem.value, elem.trailing_comment.is_some()) {
            push_block(out, s, elem_indent);
            if i + 1 < arr.elements.len() {
                out.push('\n');
                spaces(out, elem_indent);
                out.push(',');
            }
        } else {
            spaces(out, elem_indent);
            push_node(out, &elem.value, elem_indent, elem_indent);
            out.push(',');
            push_comment(out, elem.trailing_comment.as_ref());
        }
        out.push('\n');
    }
    push_trivia(out, &arr.trailing_trivia.items, elem_indent);
    spaces(out, indent);
    out.push(']');
}
