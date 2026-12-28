//! Semantic data model for Delin: [`Value`], [`Object`], [`Array`], [`Number`], and [`Decimal`].

use std::borrow::Cow;
use std::cmp::Ordering;
use std::fmt;
use std::hash::{Hash, Hasher};
use std::ops::Index;

use crate::error::{Error, ErrorKind, Result};

/// A finite IEEE 754 double-precision floating-point value (`v.is_finite()`).
///
/// # Invariants
///
/// - Never holds `NaN`, `+Infinity`, or `-Infinity`.
/// - [`PartialEq`], [`Eq`], [`PartialOrd`], [`Ord`], and [`Hash`] normalize
///   `-0.0` and `+0.0` as equal (`Decimal(-0.0) == Decimal(0.0)`, identical
///   ordering and hash).
/// - [`fmt::Display`] formats both `+0.0` and `-0.0` as `0.0`.
///   For nonzero values, it emits a shortest lossless roundtrip RFC 8259 number
///   that **always** includes `.` or `e`/`E` so formatted floats never re-parse
///   as integers.
#[derive(Debug, Clone, Copy)]
pub struct Decimal(f64);

impl Decimal {
    /// Constructs a [`Decimal`] if `value.is_finite()`, returning `None` for `NaN` or `±Infinity`.
    pub fn new(value: f64) -> Option<Self> {
        value.is_finite().then_some(Self(value))
    }

    fn normalized(self) -> f64 {
        if self.0 == 0.0 { 0.0 } else { self.0 }
    }

    /// Returns the underlying finite `f64`.
    pub fn as_f64(self) -> f64 {
        self.0
    }
}

impl Default for Decimal {
    fn default() -> Self {
        Self(0.0)
    }
}

impl PartialEq for Decimal {
    fn eq(&self, other: &Self) -> bool {
        self.0 == other.0
    }
}

impl Eq for Decimal {}

impl PartialOrd for Decimal {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

impl Ord for Decimal {
    fn cmp(&self, other: &Self) -> Ordering {
        self.normalized().total_cmp(&other.normalized())
    }
}

impl Hash for Decimal {
    fn hash<H: Hasher>(&self, state: &mut H) {
        self.normalized().to_bits().hash(state)
    }
}

impl fmt::Display for Decimal {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let v = self.0;
        if v == 0.0 {
            f.write_str("0.0")
        } else if v.abs() >= 1e16 || v.abs() < 1e-4 {
            write!(f, "{v:e}")
        } else if v.fract() == 0.0 {
            write!(f, "{v}.0")
        } else {
            write!(f, "{v}")
        }
    }
}

impl TryFrom<f64> for Decimal {
    type Error = Error;

    fn try_from(value: f64) -> Result<Self> {
        Self::new(value).ok_or_else(|| Error::from_kind(ErrorKind::NonFiniteFloat))
    }
}

impl TryFrom<f32> for Decimal {
    type Error = Error;

    fn try_from(value: f32) -> Result<Self> {
        Self::try_from(f64::from(value))
    }
}

impl From<Decimal> for f64 {
    fn from(value: Decimal) -> Self {
        value.as_f64()
    }
}

/// A Delin numeric value distinguishing exact 128-bit integers from finite IEEE 754 floats.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Number {
    /// Exact signed 128-bit integer (covers full `i64` and `u64` losslessly).
    Int(i128),
    /// Finite IEEE 754 `f64` floating-point number.
    Float(Decimal),
}

impl Number {
    /// Returns `true` if `self` is [`Number::Int`].
    pub fn is_int(&self) -> bool {
        matches!(self, Self::Int(_))
    }

    /// Returns `true` if `self` is [`Number::Float`].
    pub fn is_float(&self) -> bool {
        matches!(self, Self::Float(_))
    }

    /// Returns the exact integer if `self` is [`Number::Int`].
    pub fn as_i128(&self) -> Option<i128> {
        match self {
            Self::Int(n) => Some(*n),
            Self::Float(_) => None,
        }
    }

    /// Returns `Some(i64)` if `self` is [`Number::Int`] within `i64::MIN..=i64::MAX`.
    pub fn as_i64(&self) -> Option<i64> {
        self.as_i128()?.try_into().ok()
    }

    /// Returns `Some(u64)` if `self` is [`Number::Int`] within `0..=u64::MAX`.
    pub fn as_u64(&self) -> Option<u64> {
        self.as_i128()?.try_into().ok()
    }

    /// Returns `Some(Decimal)` if `self` is [`Number::Float`].
    pub fn as_decimal(&self) -> Option<Decimal> {
        match self {
            Self::Float(n) => Some(*n),
            Self::Int(_) => None,
        }
    }

    /// Converts this number to `f64` (exact for [`Number::Float`], `n as f64` for [`Number::Int`]).
    pub fn as_f64(&self) -> f64 {
        match self {
            Self::Int(n) => *n as f64,
            Self::Float(n) => n.as_f64(),
        }
    }
}

impl fmt::Display for Number {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Int(n) => n.fmt(f),
            Self::Float(n) => n.fmt(f),
        }
    }
}

impl From<i8> for Number {
    fn from(value: i8) -> Self {
        Self::Int(value.into())
    }
}

impl From<i16> for Number {
    fn from(value: i16) -> Self {
        Self::Int(value.into())
    }
}

impl From<i32> for Number {
    fn from(value: i32) -> Self {
        Self::Int(value.into())
    }
}

impl From<i64> for Number {
    fn from(value: i64) -> Self {
        Self::Int(value.into())
    }
}

impl From<i128> for Number {
    fn from(value: i128) -> Self {
        Self::Int(value)
    }
}

impl From<isize> for Number {
    fn from(value: isize) -> Self {
        Self::Int(value as i128)
    }
}

impl From<u8> for Number {
    fn from(value: u8) -> Self {
        Self::Int(value.into())
    }
}

impl From<u16> for Number {
    fn from(value: u16) -> Self {
        Self::Int(value.into())
    }
}

impl From<u32> for Number {
    fn from(value: u32) -> Self {
        Self::Int(value.into())
    }
}

impl From<u64> for Number {
    fn from(value: u64) -> Self {
        Self::Int(value.into())
    }
}

impl From<usize> for Number {
    fn from(value: usize) -> Self {
        Self::Int(value as i128)
    }
}

impl From<Decimal> for Number {
    fn from(value: Decimal) -> Self {
        Self::Float(value)
    }
}

impl TryFrom<f64> for Number {
    type Error = Error;

    fn try_from(value: f64) -> Result<Self> {
        Decimal::try_from(value).map(Self::Float)
    }
}

impl TryFrom<f32> for Number {
    type Error = Error;

    fn try_from(value: f32) -> Result<Self> {
        Decimal::try_from(value).map(Self::Float)
    }
}

/// An ordered array of Delin [`Value`] elements.
pub type Array = Vec<Value>;

/// An insertion-order-preserving map of unique `String` keys to [`Value`]s,
/// backed by `Vec<(String, Value)>`.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Object {
    entries: Vec<(String, Value)>,
}

impl Object {
    /// Creates an empty [`Object`].
    pub fn new() -> Self {
        Self::default()
    }

    /// Creates an empty [`Object`] pre-allocated for `capacity` entries.
    pub fn with_capacity(capacity: usize) -> Self {
        Self {
            entries: Vec::with_capacity(capacity),
        }
    }

    /// Crate-internal constructor for callers that have already verified key uniqueness
    /// (e.g. via a per-scope `HashMap` in `O(N)` parsing).
    pub(crate) fn from_vec_unchecked(entries: Vec<(String, Value)>) -> Self {
        Self { entries }
    }

    /// Crate-internal mutable access to the underlying entry vector for `O(1)` indexed
    /// folded-path insertion during `O(N)` parsing.
    pub(crate) fn entries_mut(&mut self) -> &mut Vec<(String, Value)> {
        &mut self.entries
    }

    /// Returns the number of entries in the object.
    pub fn len(&self) -> usize {
        self.entries.len()
    }

    /// Returns `true` if the object contains no entries.
    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    /// Removes all entries from the object.
    pub fn clear(&mut self) {
        self.entries.clear();
    }

    /// Looks up a value by `key`.
    pub fn get(&self, key: &str) -> Option<&Value> {
        self.iter().find(|(k, _)| k == key).map(|(_, v)| v)
    }

    /// Looks up a mutable value reference by `key`.
    pub fn get_mut(&mut self, key: &str) -> Option<&mut Value> {
        self.iter_mut().find(|(k, _)| *k == key).map(|(_, v)| v)
    }

    /// Returns `true` if `key` exists in the object.
    pub fn contains_key(&self, key: &str) -> bool {
        self.get(key).is_some()
    }

    /// Inserts or replaces `key` with `value`.
    ///
    /// If `key` already exists, updates its value in place (preserving original key order)
    /// and returns the previous value; otherwise appends `(key, value)` to the end.
    pub fn insert(&mut self, key: impl Into<String>, value: Value) -> Option<Value> {
        let key = key.into();
        if let Some(old) = self.get_mut(&key) {
            return Some(std::mem::replace(old, value));
        }
        self.entries.push((key, value));
        None
    }

    /// Removes `key` while preserving the relative order of remaining entries.
    pub fn remove(&mut self, key: &str) -> Option<Value> {
        let index = self.keys().position(|k| k == key)?;
        Some(self.entries.remove(index).1)
    }

    /// Returns a slice of all `(String, Value)` entries in insertion order.
    pub fn as_slice(&self) -> &[(String, Value)] {
        &self.entries
    }

    /// Consumes the object and returns the underlying `Vec<(String, Value)>`.
    pub fn into_entries(self) -> Vec<(String, Value)> {
        self.entries
    }

    /// Iterates over `(&str, &Value)` pairs in insertion order.
    pub fn iter(&self) -> std::slice::Iter<'_, (String, Value)> {
        self.entries.iter()
    }

    /// Iterates mutably over `(&str, &mut Value)` pairs in insertion order
    /// without exposing mutable access to keys (preserving key uniqueness).
    pub fn iter_mut(&mut self) -> IterMut<'_> {
        IterMut(self.entries.iter_mut())
    }

    /// Iterates over keys in insertion order.
    pub fn keys(&self) -> Keys<'_> {
        Keys(self.iter())
    }

    /// Iterates over values in insertion order.
    pub fn values(&self) -> Values<'_> {
        Values(self.iter())
    }

    /// Iterates mutably over values in insertion order.
    pub fn values_mut(&mut self) -> ValuesMut<'_> {
        ValuesMut(self.entries.iter_mut())
    }
}

/// An iterator over the keys of an [`Object`] in insertion order.
#[derive(Debug, Clone)]
pub struct Keys<'a>(std::slice::Iter<'a, (String, Value)>);

impl<'a> Iterator for Keys<'a> {
    type Item = &'a str;

    fn next(&mut self) -> Option<Self::Item> {
        self.0.next().map(|(key, _)| key.as_str())
    }

    fn size_hint(&self) -> (usize, Option<usize>) {
        self.0.size_hint()
    }
}

impl DoubleEndedIterator for Keys<'_> {
    fn next_back(&mut self) -> Option<Self::Item> {
        self.0.next_back().map(|(key, _)| key.as_str())
    }
}

impl ExactSizeIterator for Keys<'_> {}

/// An iterator over the values of an [`Object`] in insertion order.
#[derive(Debug, Clone)]
pub struct Values<'a>(std::slice::Iter<'a, (String, Value)>);

impl<'a> Iterator for Values<'a> {
    type Item = &'a Value;

    fn next(&mut self) -> Option<Self::Item> {
        self.0.next().map(|(_, value)| value)
    }

    fn size_hint(&self) -> (usize, Option<usize>) {
        self.0.size_hint()
    }
}

impl DoubleEndedIterator for Values<'_> {
    fn next_back(&mut self) -> Option<Self::Item> {
        self.0.next_back().map(|(_, value)| value)
    }
}

impl ExactSizeIterator for Values<'_> {}

/// A mutable iterator over the values of an [`Object`] in insertion order.
#[derive(Debug)]
pub struct ValuesMut<'a>(std::slice::IterMut<'a, (String, Value)>);

impl<'a> Iterator for ValuesMut<'a> {
    type Item = &'a mut Value;

    fn next(&mut self) -> Option<Self::Item> {
        self.0.next().map(|(_, value)| value)
    }

    fn size_hint(&self) -> (usize, Option<usize>) {
        self.0.size_hint()
    }
}

impl DoubleEndedIterator for ValuesMut<'_> {
    fn next_back(&mut self) -> Option<Self::Item> {
        self.0.next_back().map(|(_, value)| value)
    }
}

impl ExactSizeIterator for ValuesMut<'_> {}

/// A mutable iterator over `(&str, &mut Value)` entries of an [`Object`] in
/// insertion order, keeping keys immutable so key uniqueness cannot be broken.
#[derive(Debug)]
pub struct IterMut<'a>(std::slice::IterMut<'a, (String, Value)>);

impl<'a> Iterator for IterMut<'a> {
    type Item = (&'a str, &'a mut Value);

    fn next(&mut self) -> Option<Self::Item> {
        self.0.next().map(|(key, value)| (key.as_str(), value))
    }

    fn size_hint(&self) -> (usize, Option<usize>) {
        self.0.size_hint()
    }
}

impl DoubleEndedIterator for IterMut<'_> {
    fn next_back(&mut self) -> Option<Self::Item> {
        self.0.next_back().map(|(key, value)| (key.as_str(), value))
    }
}

impl ExactSizeIterator for IterMut<'_> {}

impl Index<&str> for Object {
    type Output = Value;

    fn index(&self, key: &str) -> &Self::Output {
        self.get(key)
            .unwrap_or_else(|| panic!("missing key {key:?}"))
    }
}

impl IntoIterator for Object {
    type Item = (String, Value);
    type IntoIter = std::vec::IntoIter<(String, Value)>;

    fn into_iter(self) -> Self::IntoIter {
        self.entries.into_iter()
    }
}

impl<'a> IntoIterator for &'a Object {
    type Item = &'a (String, Value);
    type IntoIter = std::slice::Iter<'a, (String, Value)>;

    fn into_iter(self) -> Self::IntoIter {
        self.iter()
    }
}

impl<'a> IntoIterator for &'a mut Object {
    type Item = (&'a str, &'a mut Value);
    type IntoIter = IterMut<'a>;

    fn into_iter(self) -> Self::IntoIter {
        self.iter_mut()
    }
}

impl<K: Into<String>> FromIterator<(K, Value)> for Object {
    fn from_iter<T: IntoIterator<Item = (K, Value)>>(iter: T) -> Self {
        let mut object = Self::new();
        object.extend(iter);
        object
    }
}

impl<K: Into<String>> Extend<(K, Value)> for Object {
    fn extend<T: IntoIterator<Item = (K, Value)>>(&mut self, iter: T) {
        for (key, value) in iter {
            self.insert(key, value);
        }
    }
}

/// Any valid Delin (and RFC 8259 JSON) semantic value.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub enum Value {
    /// Null value (`null`).
    #[default]
    Null,
    /// Boolean value (`true` or `false`).
    Bool(bool),
    /// Exact `i128` integer or finite `Decimal` floating-point number.
    Number(Number),
    /// UTF-8 string value.
    String(String),
    /// Ordered sequence of values.
    Array(Array),
    /// Insertion-order-preserving map of unique string keys to values.
    Object(Object),
}

impl Value {
    /// Returns `true` if `self` is [`Value::Null`].
    pub fn is_null(&self) -> bool {
        matches!(self, Self::Null)
    }

    /// Returns `true` if `self` is [`Value::Bool`].
    pub fn is_bool(&self) -> bool {
        matches!(self, Self::Bool(_))
    }

    /// Returns `true` if `self` is [`Value::Number`].
    pub fn is_number(&self) -> bool {
        matches!(self, Self::Number(_))
    }

    /// Returns `true` if `self` is an integer [`Value::Number`].
    pub fn is_int(&self) -> bool {
        matches!(self, Self::Number(Number::Int(_)))
    }

    /// Returns `true` if `self` is a float [`Value::Number`].
    pub fn is_float(&self) -> bool {
        matches!(self, Self::Number(Number::Float(_)))
    }

    /// Returns `true` if `self` is [`Value::String`].
    pub fn is_string(&self) -> bool {
        matches!(self, Self::String(_))
    }

    /// Returns `true` if `self` is [`Value::Array`].
    pub fn is_array(&self) -> bool {
        matches!(self, Self::Array(_))
    }

    /// Returns `true` if `self` is [`Value::Object`].
    pub fn is_object(&self) -> bool {
        matches!(self, Self::Object(_))
    }

    /// Extracts the `bool` if `self` is [`Value::Bool`].
    pub fn as_bool(&self) -> Option<bool> {
        match self {
            Self::Bool(value) => Some(*value),
            _ => None,
        }
    }

    /// Extracts the [`Number`] if `self` is [`Value::Number`].
    pub fn as_number(&self) -> Option<Number> {
        match self {
            Self::Number(value) => Some(*value),
            _ => None,
        }
    }

    /// Extracts an `i128` if `self` is `Value::Number(Number::Int(_))`.
    pub fn as_i128(&self) -> Option<i128> {
        self.as_number()?.as_i128()
    }

    /// Extracts an `i64` if `self` is an integer fitting in `i64`.
    pub fn as_i64(&self) -> Option<i64> {
        self.as_number()?.as_i64()
    }

    /// Extracts a `u64` if `self` is an integer fitting in `u64`.
    pub fn as_u64(&self) -> Option<u64> {
        self.as_number()?.as_u64()
    }

    /// Extracts an `f64` if `self` is [`Value::Number`].
    pub fn as_f64(&self) -> Option<f64> {
        Some(self.as_number()?.as_f64())
    }

    /// Extracts `&str` if `self` is [`Value::String`].
    pub fn as_str(&self) -> Option<&str> {
        match self {
            Self::String(value) => Some(value),
            _ => None,
        }
    }

    /// Extracts `&Array` if `self` is [`Value::Array`].
    pub fn as_array(&self) -> Option<&Array> {
        match self {
            Self::Array(value) => Some(value),
            _ => None,
        }
    }

    /// Extracts `&mut Array` if `self` is [`Value::Array`].
    pub fn as_array_mut(&mut self) -> Option<&mut Array> {
        match self {
            Self::Array(value) => Some(value),
            _ => None,
        }
    }

    /// Extracts `&Object` if `self` is [`Value::Object`].
    pub fn as_object(&self) -> Option<&Object> {
        match self {
            Self::Object(value) => Some(value),
            _ => None,
        }
    }

    /// Extracts `&mut Object` if `self` is [`Value::Object`].
    pub fn as_object_mut(&mut self) -> Option<&mut Object> {
        match self {
            Self::Object(value) => Some(value),
            _ => None,
        }
    }

    /// Looks up `key` if `self` is [`Value::Object`].
    pub fn get(&self, key: &str) -> Option<&Value> {
        self.as_object()?.get(key)
    }

    /// Looks up `key` mutably if `self` is [`Value::Object`].
    pub fn get_mut(&mut self, key: &str) -> Option<&mut Value> {
        self.as_object_mut()?.get_mut(key)
    }

    /// Looks up `index` if `self` is [`Value::Array`].
    pub fn get_index(&self, index: usize) -> Option<&Value> {
        self.as_array()?.get(index)
    }

    /// Looks up `index` mutably if `self` is [`Value::Array`].
    pub fn get_index_mut(&mut self, index: usize) -> Option<&mut Value> {
        self.as_array_mut()?.get_mut(index)
    }
}

impl From<bool> for Value {
    fn from(value: bool) -> Self {
        Self::Bool(value)
    }
}

impl From<Number> for Value {
    fn from(value: Number) -> Self {
        Self::Number(value)
    }
}

impl From<Decimal> for Value {
    fn from(value: Decimal) -> Self {
        Self::Number(value.into())
    }
}

impl From<i8> for Value {
    fn from(value: i8) -> Self {
        Self::Number(value.into())
    }
}

impl From<i16> for Value {
    fn from(value: i16) -> Self {
        Self::Number(value.into())
    }
}

impl From<i32> for Value {
    fn from(value: i32) -> Self {
        Self::Number(value.into())
    }
}

impl From<i64> for Value {
    fn from(value: i64) -> Self {
        Self::Number(value.into())
    }
}

impl From<i128> for Value {
    fn from(value: i128) -> Self {
        Self::Number(value.into())
    }
}

impl From<isize> for Value {
    fn from(value: isize) -> Self {
        Self::Number(value.into())
    }
}

impl From<u8> for Value {
    fn from(value: u8) -> Self {
        Self::Number(value.into())
    }
}

impl From<u16> for Value {
    fn from(value: u16) -> Self {
        Self::Number(value.into())
    }
}

impl From<u32> for Value {
    fn from(value: u32) -> Self {
        Self::Number(value.into())
    }
}

impl From<u64> for Value {
    fn from(value: u64) -> Self {
        Self::Number(value.into())
    }
}

impl From<usize> for Value {
    fn from(value: usize) -> Self {
        Self::Number(value.into())
    }
}

impl From<String> for Value {
    fn from(value: String) -> Self {
        Self::String(value)
    }
}

impl From<&str> for Value {
    fn from(value: &str) -> Self {
        Self::String(value.into())
    }
}

impl<'a> From<Cow<'a, str>> for Value {
    fn from(value: Cow<'a, str>) -> Self {
        Self::String(value.into_owned())
    }
}

impl From<Array> for Value {
    fn from(value: Array) -> Self {
        Self::Array(value)
    }
}

impl From<Object> for Value {
    fn from(value: Object) -> Self {
        Self::Object(value)
    }
}

impl<T> From<Option<T>> for Value
where
    Value: From<T>,
{
    fn from(value: Option<T>) -> Self {
        value.map_or(Self::Null, Self::from)
    }
}

impl TryFrom<f64> for Value {
    type Error = Error;

    fn try_from(value: f64) -> Result<Self> {
        Number::try_from(value).map(Self::Number)
    }
}

impl TryFrom<f32> for Value {
    type Error = Error;

    fn try_from(value: f32) -> Result<Self> {
        Number::try_from(value).map(Self::Number)
    }
}
