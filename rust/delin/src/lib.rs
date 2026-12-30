//! **Delin** (`.dln`): a line- and lexical-block-delimited, human-friendly,
//! deterministic roundtrip (`Text ⇄ Value/JSON`) static data notation.
//!
//! Delin is a 100% strict *syntactic* superset of RFC 8259 JSON, paired with
//! deterministic semantic validation where RFC 8259 leaves limits or behavior
//! to implementations: unique member names per lexical scope (§4), paired
//! UTF-16 surrogates decoding to valid UTF-8 scalar values (§8.2), lossless
//! `i128` integer and finite IEEE 754 `f64` [`Decimal`] bounds (§6), and
//! bounded container nesting depth [`MAX_DEPTH`] (§9).
//!
//! This crate provides the pure static data API (`parse`, [`Value`], pretty-print
//! value serialization, RFC 8259 JSON conversion, and optional `serde` support).
//! For comment-, blank-line-, and folded-path-preserving syntax trees and
//! canonical source formatting, use the companion `delin-edit` crate.
//!
//! See `spec/delin.abnf` at the repository root for the normative RFC 5234 formal grammar.

pub mod error;
mod json;
mod lexer;
mod parser;
mod render;
#[cfg(feature = "serde")]
pub mod serde_de;
#[cfg(feature = "serde")]
pub mod serde_ser;
pub mod value;

/// Unstable internal primitives shared with the companion `delin-edit` crate.
///
/// Not part of `delin`'s public SemVer contract.
#[doc(hidden)]
pub mod __private {
    pub use crate::lexer::{Lexer, Token, TokenKind};
    pub use crate::parser::Scope;

    pub fn push_json_string(out: &mut String, s: &str) {
        crate::json::push_json_string(out, s);
    }

    pub fn is_valid_bare_key(s: &str) -> bool {
        crate::render::is_valid_bare_key(s)
    }
}

pub use crate::error::{Error, ErrorKind, MAX_DEPTH, Position, Result, Span};
pub use crate::render::{render_value, render_value_compact};
#[cfg(feature = "serde")]
pub use crate::serde_ser::ValueSerializer;
pub use crate::value::{Array, Decimal, Number, Object, Value};

/// Parses a `.dln` document directly into its semantic [`Value`].
pub fn parse(input: &str) -> Result<Value> {
    parser::parse(input)
}

/// Serializes a [`Value`] into a compact RFC 8259 JSON string.
pub fn to_json(value: &Value) -> String {
    json::to_json_string(value)
}

/// Serializes a [`Value`] into a 2-space pretty-printed RFC 8259 JSON string.
pub fn to_json_pretty(value: &Value) -> String {
    json::to_json_string_pretty(value)
}

/// Parses a strict RFC 8259 JSON string into a [`Value`].
pub fn from_json(input: &str) -> Result<Value> {
    json::from_json_str(input)
}

/// Deserializes an instance of `T` from a `.dln` string slice.
#[cfg(feature = "serde")]
pub fn from_str<T>(input: &str) -> Result<T>
where
    T: serde::de::DeserializeOwned,
{
    serde_de::from_str(input)
}

/// Serializes a Rust value into a canonically formatted `.dln` string.
#[cfg(feature = "serde")]
pub fn to_string<T>(value: &T) -> Result<String>
where
    T: serde::Serialize + ?Sized,
{
    serde_ser::to_string(value)
}

/// Serializes a Rust value as single-line Delin without a trailing newline.
#[cfg(feature = "serde")]
pub fn to_string_compact<T>(value: &T) -> Result<String>
where
    T: serde::Serialize + ?Sized,
{
    serde_ser::to_string_compact(value)
}

/// Converts a Rust value into a Delin [`Value`].
#[cfg(feature = "serde")]
pub fn to_value<T>(value: &T) -> Result<Value>
where
    T: serde::Serialize + ?Sized,
{
    serde_ser::to_value(value)
}

/// Interprets a Delin [`Value`] as an instance of type `T`.
#[cfg(feature = "serde")]
pub fn from_value<T>(value: Value) -> Result<T>
where
    T: serde::de::DeserializeOwned,
{
    serde_de::from_value(value)
}
