//! WebAssembly bridge for Delin formatting, JSON conversion, and structured editor diagnostics.

use std::alloc::{Layout, alloc, dealloc, handle_alloc_error};
use std::cell::RefCell;
use std::ptr::NonNull;

thread_local! {
    static OUTPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

/// Allocates an uninitialized input buffer of `len` bytes, or returns a
/// non-null dangling pointer for zero bytes. Release it with [delin_free].
#[unsafe(no_mangle)]
pub extern "C" fn delin_alloc(len: usize) -> *mut u8 {
    if len == 0 {
        return NonNull::<u8>::dangling().as_ptr();
    }
    let layout = Layout::array::<u8>(len).expect("invalid input buffer size");
    let ptr = unsafe { alloc(layout) };
    if ptr.is_null() {
        handle_alloc_error(layout);
    }
    ptr
}

/// Releases an input buffer. Null pointers and zero lengths are ignored.
///
/// # Safety
///
/// For a non-null pointer and nonzero length, the caller must exclusively
/// own a live allocation returned by [delin_alloc] with the same length.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn delin_free(ptr: *mut u8, len: usize) {
    if len == 0 || ptr.is_null() {
        return;
    }
    let layout = Layout::array::<u8>(len).expect("invalid input buffer size");
    unsafe { dealloc(ptr, layout) };
}

/// Borrows the current thread's UTF-8 output until its next [delin_run] or
/// thread exit. Read only [delin_output_len] bytes and never free this pointer.
#[unsafe(no_mangle)]
pub extern "C" fn delin_output_ptr() -> *const u8 {
    OUTPUT.with(|buf| buf.borrow().as_ptr())
}

/// Returns the byte length of the current thread's output or diagnostic.
#[unsafe(no_mangle)]
pub extern "C" fn delin_output_len() -> usize {
    OUTPUT.with(|buf| buf.borrow().len())
}

/// Executes a Delin WebAssembly operation:
/// - `0`: format `.dln` canonically (`delin_edit::format_str`).
/// - `1`: convert `.dln` to 2-space pretty JSON with trailing `\n`.
/// - `2`: convert `.dln` to compact JSON with trailing `\n`.
/// - `3`: convert strict RFC 8259 JSON to idiomatic `.dln`.
/// - `4`: validate `.dln` and return structured UTF-8 JSON diagnostic on error:
///   - status `0`: empty output (`delin_output_len() == 0`).
///   - status `1`: compact JSON object with `{ kind, reason, line, column, offset, endOffset, previous? }`
///     where `offset` and `endOffset` are 0-based UTF-16 code-unit offsets matching JS/VS Code
///     `document.positionAt`, `line` and `column` are 1-based line and Unicode scalar column,
///     and `previous` (`{ line, column, offset, endOffset }`) is present when a related span exists.
///     Spanless [`delin::Error`] values (`err.span().is_none()`) serialize safely without panicking
///     using `line: 1, column: 1, offset: 0, endOffset: 0` and omit `previous`.
/// - `5`: serialize `.dln` as compact Delin with trailing `\n`.
///
/// Returns `0` for success or `1` for failure. Retrieve the result or diagnostic with
/// [delin_output_ptr] and [delin_output_len]. Zero length means empty input. A null pointer
/// with nonzero length is an error.
///
/// # Safety
///
/// For a non-null pointer and nonzero length, the input must span at most
/// `isize::MAX` initialized bytes in one allocation and remain readable and
/// unmodified while borrowed.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn delin_run(op: u32, ptr: *const u8, len: usize) -> u32 {
    let fail = |message: String| {
        OUTPUT.with(|buf| *buf.borrow_mut() = message.into_bytes());
        1
    };
    let fail_diagnostic = |message: String| {
        if op == 4 {
            fail(diagnostic_error_json(&delin::Error::custom(message), ""))
        } else {
            fail(message)
        }
    };
    let bytes = if len == 0 {
        &[]
    } else if ptr.is_null() {
        return fail_diagnostic("null input pointer".into());
    } else {
        unsafe { std::slice::from_raw_parts(ptr, len) }
    };
    let src = match std::str::from_utf8(bytes) {
        Ok(src) => src,
        Err(err) => return fail_diagnostic(err.to_string()),
    };
    if op == 4 {
        return match delin::parse(src) {
            Ok(_) => {
                OUTPUT.with(|buf| buf.borrow_mut().clear());
                0
            }
            Err(err) => fail(diagnostic_error_json(&err, src)),
        };
    }
    let result = match op {
        0 => delin_edit::format_str(src),
        1 => delin::parse(src).map(|v| format!("{}\n", delin::to_json_pretty(&v))),
        2 => delin::parse(src).map(|v| format!("{}\n", delin::to_json(&v))),
        3 => delin::from_json(src).map(|v| delin::render_value(&v)),
        5 => delin::parse(src).map(|v| format!("{}\n", delin::render_value_compact(&v))),
        _ => return fail(format!("unknown operation: {op}")),
    };
    match result {
        Ok(s) => {
            OUTPUT.with(|buf| *buf.borrow_mut() = s.into_bytes());
            0
        }
        Err(err) => fail(err.to_string()),
    }
}

/// Encodes a [`delin::Error`] as a compact RFC 8259 JSON diagnostic object with
/// UTF-16 code-unit `offset` / `endOffset` fields for JS / VS Code consumers.
///
/// When `err.span()` is `None` (e.g. spanless `Error::custom`), defaults safely
/// to `line: 1, column: 1, offset: 0, endOffset: 0` without panicking and omits
/// `previous`.
fn diagnostic_error_json(err: &delin::Error, src: &str) -> String {
    use delin::{ErrorKind, Object, Span};

    let kind = match err.kind() {
        ErrorKind::UnexpectedChar(_) => "UnexpectedChar",
        ErrorKind::UnexpectedEof => "UnexpectedEof",
        ErrorKind::Syntax(_) => "Syntax",
        ErrorKind::UnterminatedString => "UnterminatedString",
        ErrorKind::InvalidEscape(_) => "InvalidEscape",
        ErrorKind::ControlChar(_) => "ControlChar",
        ErrorKind::InvalidBlockString => "InvalidBlockString",
        ErrorKind::InvalidNumber => "InvalidNumber",
        ErrorKind::NumberOutOfRange => "NumberOutOfRange",
        ErrorKind::NonFiniteFloat => "NonFiniteFloat",
        ErrorKind::DuplicateKey { .. } => "DuplicateKey",
        ErrorKind::PathConflict { .. } => "PathConflict",
        ErrorKind::ReopenedExplicitObject { .. } => "ReopenedExplicitObject",
        ErrorKind::DepthLimitExceeded => "DepthLimitExceeded",
        ErrorKind::KeyMustBeString => "KeyMustBeString",
        ErrorKind::Custom(_) => "Custom",
        _ => "Custom",
    };
    let utf16_offset = |byte: usize| {
        let mut byte = byte.min(src.len());
        while !src.is_char_boundary(byte) {
            byte -= 1;
        }
        src[..byte].encode_utf16().count()
    };
    let insert_span = |object: &mut Object, span: Span| {
        object.insert("line", span.start.line.into());
        object.insert("column", span.start.column.into());
        object.insert("offset", utf16_offset(span.start.offset).into());
        object.insert("endOffset", utf16_offset(span.end.offset).into());
    };

    let mut diagnostic = Object::with_capacity(7);
    diagnostic.insert("kind", kind.into());
    diagnostic.insert("reason", err.message().into());
    insert_span(&mut diagnostic, err.span().unwrap_or_default());
    if let (Some(_), Some(prev)) = (err.span(), err.related_span()) {
        let mut previous = Object::with_capacity(4);
        insert_span(&mut previous, prev);
        diagnostic.insert("previous", previous.into());
    }
    delin::to_json(&diagnostic.into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::ptr;

    fn run(op: u32, input: &str) -> (u32, String) {
        let len = input.len();
        let ptr = delin_alloc(len);
        unsafe {
            ptr.copy_from_nonoverlapping(input.as_ptr(), len);
            let status = delin_run(op, ptr, len);
            let bytes = std::slice::from_raw_parts(delin_output_ptr(), delin_output_len());
            let output = String::from_utf8(bytes.to_vec()).unwrap();
            delin_free(ptr, len);
            (status, output)
        }
    }

    #[test]
    fn empty_input() {
        let ptr = delin_alloc(0);
        assert!(!ptr.is_null());
        unsafe {
            delin_free(ptr, 0);
            delin_free(ptr::null_mut(), 0);
            assert_eq!(delin_run(0, ptr::null(), 0), 0);
        }
        assert_eq!(delin_output_len(), 0);
    }

    #[test]
    fn format_and_convert() {
        let dln = "port: 80\n";
        let pretty = "{\n  \"port\": 80\n}\n";
        let compact = "{\"port\":80}\n";
        assert_eq!(run(0, "port:80"), (0, dln.into()));
        assert_eq!(run(1, dln), (0, pretty.into()));
        assert_eq!(run(2, dln), (0, compact.into()));
        assert_eq!(run(3, compact), (0, dln.into()));
        assert_eq!(run(5, "server.port: 80\n"), (0, "server.port:80\n".into()));
    }

    #[test]
    fn diagnostics() {
        let (status, message) = run(0, "[1\n2]");
        assert_eq!(status, 1);
        assert!(!message.is_empty());
        assert_eq!(run(99, "null"), (1, "unknown operation: 99".into()));
    }

    #[test]
    fn validation_clears_output_on_success() {
        assert_eq!(run(4, "[").0, 1);
        assert_eq!(run(4, "port: 80"), (0, String::new()));
        assert_eq!(delin_output_len(), 0);
    }

    #[test]
    fn syntax_diagnostic_uses_scalar_columns_and_utf16_offsets() {
        let (status, output) = run(4, "[\r\n\"😀\" 23]");
        assert_eq!(status, 1);
        let value = delin::from_json(&output).unwrap();
        let diagnostic = value.as_object().unwrap();
        assert_eq!(diagnostic["kind"], "Syntax".into());
        assert_eq!(
            diagnostic["reason"],
            "expected ',' or ']' after array element".into()
        );
        assert_eq!(diagnostic["line"], 2.into());
        assert_eq!(diagnostic["column"], 5.into());
        assert_eq!(diagnostic["offset"], 8.into());
        assert_eq!(diagnostic["endOffset"], 10.into());
        assert!(!diagnostic.contains_key("previous"));
    }

    #[test]
    fn duplicate_key_diagnostic_includes_previous_definition() {
        let (status, output) = run(4, "# 😀\r\n  \"😀\": 1\r\n\"😀\": 2");
        assert_eq!(status, 1);
        let value = delin::from_json(&output).unwrap();
        let diagnostic = value.as_object().unwrap();
        assert_eq!(diagnostic["kind"], "DuplicateKey".into());
        assert_eq!(
            diagnostic["previous"],
            delin::from_json(r#"{"line":2,"column":3,"offset":8,"endOffset":12}"#).unwrap()
        );
    }

    #[test]
    fn invalid_inputs_return_spanless_diagnostics() {
        let invalid = [0xff, 0xfe];
        for (ptr, len) in [(ptr::null(), 3), (invalid.as_ptr(), invalid.len())] {
            assert_eq!(unsafe { delin_run(4, ptr, len) }, 1);
            let bytes =
                unsafe { std::slice::from_raw_parts(delin_output_ptr(), delin_output_len()) };
            let output = std::str::from_utf8(bytes).unwrap();
            let value = delin::from_json(output).unwrap();
            assert_eq!(output, delin::to_json(&value));
            let diagnostic = value.as_object().unwrap();
            assert_eq!(diagnostic["kind"], "Custom".into());
            assert_eq!(diagnostic["line"], 1.into());
            assert_eq!(diagnostic["column"], 1.into());
            assert_eq!(diagnostic["offset"], 0.into());
            assert_eq!(diagnostic["endOffset"], 0.into());
            assert!(!diagnostic.contains_key("previous"));
        }
    }

    #[test]
    fn spanless_custom_diagnostic() {
        assert_eq!(
            diagnostic_error_json(&delin::Error::custom("x"), ""),
            r#"{"kind":"Custom","reason":"x","line":1,"column":1,"offset":0,"endOffset":0}"#
        );
    }
}
