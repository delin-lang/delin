//! Idiomatic `.dln` pretty-print serializer for semantic [`Value`]s.
//!
//! For comment-, blank-line-, and folded-path-preserving document formatting,
//! use the companion `delin-edit` crate.

use std::fmt::{self, Write};

use crate::json::push_json_string;
use crate::value::{Object, Value};

const MAX_INLINE_WIDTH: usize = 80;

/// Renders a semantic [`Value`] into idiomatic canonical `.dln` text.
///
/// Rendering is infallible and operates directly on [`Value`] without allocating
/// an intermediate syntax tree. To round-trip through [`crate::parse`],
/// caller-constructed [`Value`]s must stay within [`crate::error::MAX_DEPTH`]
/// (128 nested containers).
pub fn render_value(value: &Value) -> String {
    let mut out = String::new();
    if let Some(object) = value.as_object().filter(|object| !object.is_empty()) {
        push_entries(&mut out, object, 0);
        return out;
    }
    if let Some(s) = block_string(value) {
        push_block(&mut out, s, 0);
    } else {
        push_node(&mut out, value, 0, 0);
    }
    out.push('\n');
    out
}

/// Renders a semantic [`Value`] on one line without a trailing newline.
/// Nonempty root objects omit braces and single-key child objects fold into dotted paths.
pub fn render_value_compact(value: &Value) -> String {
    let mut out = String::new();
    push_compact(&mut out, value, true);
    out
}

fn push_compact(out: &mut String, value: &Value, root: bool) {
    if push_leaf(out, value) {
        return;
    }
    match value {
        Value::Object(object) => {
            if !root {
                out.push('{');
            }
            for (i, (key, child)) in object.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                push_key(out, key);
                let mut node = child;
                while let Some([(segment, next)]) = node.as_object().map(Object::as_slice) {
                    out.push('.');
                    push_key(out, segment);
                    node = next;
                }
                out.push(':');
                push_compact(out, node, false);
            }
            if !root {
                out.push('}');
            }
        }
        Value::Array(array) => {
            out.push('[');
            for (i, child) in array.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                push_compact(out, child, false);
            }
            out.push(']');
        }
        _ => unreachable!("scalars are leaves"),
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

fn push_key(out: &mut String, key: &str) {
    if is_valid_bare_key(key) {
        out.push_str(key);
    } else {
        push_json_string(out, key);
    }
}

fn block_string(value: &Value) -> Option<&str> {
    value.as_str().filter(|s| {
        s.contains('\n')
            && s.chars()
                .all(|c| c == '\n' || c == '\t' || (c >= ' ' && c != '\x7f'))
    })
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

fn push_entries(out: &mut String, object: &Object, indent: usize) {
    for (key, value) in object {
        spaces(out, indent);
        let start = out.len();
        push_key(out, key);
        if let Some(s) = block_string(value) {
            out.push_str(":\n");
            push_block(out, s, indent + 2);
        } else {
            out.push_str(": ");
            let prefix = indent + out[start..].chars().count();
            push_node(out, value, indent, prefix);
        }
        out.push('\n');
    }
}

fn push_leaf(out: &mut String, value: &Value) -> bool {
    match value {
        Value::Null => out.push_str("null"),
        Value::Bool(b) => out.push_str(if *b { "true" } else { "false" }),
        Value::Number(n) => write!(out, "{n}").unwrap(),
        Value::String(s) => push_json_string(out, s),
        Value::Object(object) if object.is_empty() => out.push_str("{}"),
        Value::Array(array) if array.is_empty() => out.push_str("[]"),
        _ => return false,
    }
    true
}

fn push_inline_array(out: &mut String, array: &[Value]) -> bool {
    out.push('[');
    for (i, value) in array.iter().enumerate() {
        if i > 0 {
            out.push_str(", ");
        }
        if block_string(value).is_some() || !push_leaf(out, value) {
            return false;
        }
    }
    out.push(']');
    true
}

fn push_inline_object(out: &mut String, object: &Object, allow_nested: bool) -> bool {
    out.push_str("{ ");
    for (i, (key, value)) in object.iter().enumerate() {
        if i > 0 {
            out.push_str(", ");
        }
        push_key(out, key);
        out.push_str(": ");
        if block_string(value).is_some() {
            return false;
        }
        if push_leaf(out, value) {
            continue;
        }
        let inline = match value {
            Value::Array(array) => push_inline_array(out, array),
            Value::Object(inner) if allow_nested => push_inline_object(out, inner, false),
            _ => false,
        };
        if !inline {
            return false;
        }
    }
    out.push_str(" }");
    true
}

// Try the entire container in the output buffer, discarding partial lines on failure.
fn try_inline(out: &mut String, value: &Value, prefix: usize) -> bool {
    let start = out.len();
    let inline = match value {
        Value::Object(object) => push_inline_object(out, object, true),
        Value::Array(array) => push_inline_array(out, array),
        _ => unreachable!("only non-empty containers need a width check"),
    };
    if inline && prefix + out[start..].chars().count() <= MAX_INLINE_WIDTH {
        return true;
    }
    out.truncate(start);
    false
}

fn push_node(out: &mut String, value: &Value, indent: usize, prefix: usize) {
    if push_leaf(out, value) || try_inline(out, value, prefix) {
        return;
    }
    match value {
        Value::Object(object) => {
            out.push_str("{\n");
            push_entries(out, object, indent + 2);
            spaces(out, indent);
            out.push('}');
        }
        Value::Array(array) => push_multiline_array(out, array, indent),
        _ => unreachable!("scalars are leaves"),
    }
}

fn push_multiline_array(out: &mut String, array: &[Value], indent: usize) {
    let elem_indent = indent + 2;
    let start = out.len();
    let hug = array.iter().all(|value| {
        matches!(value, Value::Object(object) if !object.is_empty())
            && !try_inline(out, value, elem_indent)
    });
    out.truncate(start);
    if hug {
        out.push_str("[{");
        for (i, value) in array.iter().enumerate() {
            if i > 0 {
                out.push_str("}, {");
            }
            out.push('\n');
            if let Value::Object(object) = value {
                push_entries(out, object, elem_indent);
            }
            spaces(out, indent);
        }
        out.push_str("}]");
        return;
    }

    out.push_str("[\n");
    for (i, value) in array.iter().enumerate() {
        if let Some(s) = block_string(value) {
            push_block(out, s, elem_indent);
            if i + 1 < array.len() {
                out.push('\n');
                spaces(out, elem_indent);
                out.push(',');
            }
        } else {
            spaces(out, elem_indent);
            push_node(out, value, elem_indent, elem_indent);
            out.push(',');
        }
        out.push('\n');
    }
    spaces(out, indent);
    out.push(']');
}

/// Returns `true` if `s` matches the Delin `bare-key` grammar
/// `[A-Za-z_$][A-Za-z0-9_$-]*` and can therefore be rendered unquoted.
pub(crate) fn is_valid_bare_key(s: &str) -> bool {
    let mut bytes = s.bytes();
    matches!(bytes.next(), Some(b'A'..=b'Z' | b'a'..=b'z' | b'_' | b'$'))
        && bytes.all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'$' | b'-'))
}
