//! WebAssembly bridge for Delin formatting and JSON conversion.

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

/// Formats Delin (0), converts Delin to pretty (1) or compact (2) JSON,
/// or converts JSON to Delin (3). Returns 0 for success or 1 for failure.
/// Retrieve the result or diagnostic with [delin_output_ptr] and [delin_output_len].
/// Zero length means empty input. A null pointer with nonzero length is an error.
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
    let bytes = if len == 0 {
        &[]
    } else if ptr.is_null() {
        return fail("null input pointer".into());
    } else {
        unsafe { std::slice::from_raw_parts(ptr, len) }
    };
    let src = match std::str::from_utf8(bytes) {
        Ok(src) => src,
        Err(err) => return fail(err.to_string()),
    };
    let result = match op {
        0 => delin::format_str(src),
        1 => delin::parse_value(src).map(|v| format!("{}\n", delin::to_json_pretty(&v))),
        2 => delin::parse_value(src).map(|v| format!("{}\n", delin::to_json(&v))),
        3 => delin::from_json(src).map(|v| delin::render_value(&v)),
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
    }

    #[test]
    fn diagnostics() {
        let (status, message) = run(0, "[1\n2]");
        assert_eq!(status, 1);
        assert!(!message.is_empty());
        assert_eq!(run(99, "null"), (1, "unknown operation: 99".into()));
    }
}
