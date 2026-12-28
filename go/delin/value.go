package delin

import (
	"iter"
	"math"
	"slices"
	"unicode/utf8"
)

// Kind identifies the semantic variant of a [Value] or [DocNode].
type Kind uint8

const (
	// KindNull represents the null literal.
	KindNull Kind = iota
	// KindBool represents a boolean (true or false).
	KindBool
	// KindInt represents an exact signed 128-bit integer (Int128).
	KindInt
	// KindFloat represents a finite IEEE 754 float64 (Decimal).
	KindFloat
	// KindString represents a UTF-8 string.
	KindString
	// KindArray represents an ordered sequence of Values.
	KindArray
	// KindObject represents an insertion-order-preserving map of unique string keys to Values.
	KindObject
)

// String returns the lowercase name of k ("null", "bool", "int", "float",
// "string", "array", or "object").
func (k Kind) String() string {
	if k > KindObject {
		return "unknown"
	}
	return [...]string{"null", "bool", "int", "float", "string", "array", "object"}[k]
}

// Value represents any valid Delin (and RFC 8259 JSON) semantic value.
//
// The zero Value is KindNull. Integers (KindInt, backed by Int128) and floats
// (KindFloat, backed by Decimal) remain strictly distinct in both equality and
// serialization.
type Value struct {
	kind Kind
	num  Int128  // KindInt payload; KindBool uses num.lo != 0; KindFloat stores float64 bits in num.lo
	str  string  // KindString payload
	arr  []Value // KindArray payload
	obj  *Object // KindObject payload
}

// NullValue returns a KindNull Value.
func NullValue() Value {
	return Value{}
}

// BoolValue returns a KindBool Value.
func BoolValue(v bool) Value {
	value := Value{kind: KindBool}
	if v {
		value.num.lo = 1
	}
	return value
}

// IntValue returns a KindInt Value from an exact Int128.
func IntValue(v Int128) Value {
	return Value{kind: KindInt, num: v}
}

// Int64Value returns a KindInt Value from an int64.
func Int64Value(v int64) Value {
	return IntValue(Int128FromInt64(v))
}

// Uint64Value returns a KindInt Value from a uint64.
func Uint64Value(v uint64) Value {
	return IntValue(Int128FromUint64(v))
}

// FloatValue returns a KindFloat Value from a finite Decimal.
func FloatValue(v Decimal) Value {
	return Value{kind: KindFloat, num: Int128{lo: math.Float64bits(v.Float64())}}
}

// StringValue returns a KindString Value.
func StringValue(v string) Value {
	return Value{kind: KindString, str: v}
}

// ArrayValue returns a KindArray Value wrapping elems.
func ArrayValue(elems []Value) Value {
	return Value{kind: KindArray, arr: elems}
}

// ObjectValue returns a KindObject Value wrapping obj.
// If obj is nil, an empty Object is used.
func ObjectValue(obj *Object) Value {
	if obj == nil {
		obj = NewObject()
	} else if obj.core == nil {
		// Document construction and decoding read the wrapped entries directly.
		obj.core = &objectCore{}
	}
	return Value{kind: KindObject, obj: obj}
}

// Kind returns the semantic Kind of v.
func (v Value) Kind() Kind {
	return v.kind
}

// IsNull reports whether v is KindNull.
func (v Value) IsNull() bool {
	return v.kind == KindNull
}

// IsNumber reports whether v is KindInt or KindFloat.
func (v Value) IsNumber() bool {
	return v.kind == KindInt || v.kind == KindFloat
}

// AsBool returns the boolean value and true if v is KindBool.
func (v Value) AsBool() (bool, bool) {
	return v.kind == KindBool && v.num.lo != 0, v.kind == KindBool
}

// AsInt128 returns the exact Int128 and true if v is KindInt.
func (v Value) AsInt128() (Int128, bool) {
	if v.kind != KindInt {
		return Int128{}, false
	}
	return v.num, true
}

// AsInt64 returns the int64 value and true if v is KindInt and fits in int64.
func (v Value) AsInt64() (int64, bool) {
	if v.kind != KindInt {
		return 0, false
	}
	return v.num.Int64()
}

// AsUint64 returns the uint64 value and true if v is KindInt and fits in uint64.
func (v Value) AsUint64() (uint64, bool) {
	if v.kind != KindInt {
		return 0, false
	}
	return v.num.Uint64()
}

// AsDecimal returns the finite Decimal and true if v is KindFloat.
func (v Value) AsDecimal() (Decimal, bool) {
	if v.kind != KindFloat {
		return Decimal{}, false
	}
	return Decimal{value: math.Float64frombits(v.num.lo)}, true
}

// AsFloat64 returns a float64 and true if v is KindFloat or KindInt.
// For KindInt, values with |i| > 2^53 are rounded to the nearest IEEE 754
// float64; use AsDecimal for strict KindFloat-only extraction.
func (v Value) AsFloat64() (float64, bool) {
	if v.kind == KindInt {
		return v.num.Float64(), true
	}
	d, ok := v.AsDecimal()
	return d.Float64(), ok
}

// AsString returns the string value and true if v is KindString.
func (v Value) AsString() (string, bool) {
	return v.str, v.kind == KindString
}

// AsArray returns the element slice and true if v is KindArray.
func (v Value) AsArray() ([]Value, bool) {
	return v.arr, v.kind == KindArray
}

// AsObject returns the *Object and true if v is KindObject.
func (v Value) AsObject() (*Object, bool) {
	return v.obj, v.kind == KindObject
}

// Get looks up key if v is KindObject, returning (Value{}, false) otherwise.
func (v Value) Get(key string) (Value, bool) {
	return v.obj.Get(key)
}

// Index returns element i if v is KindArray and 0 <= i < len(arr),
// returning (Value{}, false) otherwise.
func (v Value) Index(i int) (Value, bool) {
	if i < 0 || i >= len(v.arr) {
		return Value{}, false
	}
	return v.arr[i], true
}

// Equal reports whether v and other are semantically equal.
//
// KindInt and KindFloat are never equal to each other, Decimal compares -0.0
// and +0.0 as equal, and Object equality compares entries in insertion order.
func (v Value) Equal(other Value) bool {
	return v.equal(other, make(map[equalPair]bool))
}

type equalPair struct {
	left, right containerID
}

func (v Value) equal(other Value, seen map[equalPair]bool) bool {
	if v.kind != other.kind {
		return false
	}
	var n, m int
	switch v.kind {
	case KindFloat:
		a, _ := v.AsDecimal()
		b, _ := other.AsDecimal()
		return a.Cmp(b) == 0
	case KindString:
		return v.str == other.str
	case KindArray:
		n, m = len(v.arr), len(other.arr)
	case KindObject:
		n, m = v.obj.Len(), other.obj.Len()
	default:
		return v.num == other.num
	}
	if n != m || n == 0 {
		return n == m
	}

	pair := equalPair{v.containerID(), other.containerID()}
	if seen[pair] {
		return true
	}
	seen[pair] = true
	defer delete(seen, pair)

	if v.kind == KindArray {
		return slices.EqualFunc(v.arr, other.arr, func(a, b Value) bool {
			return a.equal(b, seen)
		})
	}
	return slices.EqualFunc(v.obj.entries, other.obj.entries, func(a, b Entry) bool {
		return a.Key == b.Key && a.Value.equal(b.Value, seen)
	})
}

// Clone returns a deep copy of v, preserving cycles and shared containers.
func (v Value) Clone() Value {
	return v.clone(make(map[containerID]Value))
}

func (v Value) clone(memo map[containerID]Value) Value {
	if v.kind != KindArray && v.kind != KindObject {
		return v
	}
	if v.kind == KindArray && len(v.arr) == 0 {
		return ArrayValue(slices.Clone(v.arr))
	}
	id := v.containerID()
	if clone, ok := memo[id]; ok {
		return clone
	}
	if v.kind == KindArray {
		clone := ArrayValue(make([]Value, len(v.arr)))
		memo[id] = clone
		for i, elem := range v.arr {
			clone.arr[i] = elem.clone(memo)
		}
		return clone
	}
	clone := ObjectValue(newObject(v.obj.Len()))
	if id.object != nil {
		memo[id] = clone
	}
	for key, child := range v.obj.All() {
		clone.obj.Set(key, child.clone(memo))
	}
	return clone
}

// Format validates v (valid UTF-8 strings/keys and nesting within [MaxDepth],
// rejecting cyclic container graphs) and renders v into idiomatic canonical
// Delin bytes. Non-empty root objects use implicit top-level layout (omitting
// outer braces).
func (v Value) Format() ([]byte, error) {
	return renderValue(v)
}

// String renders v into idiomatic canonical Delin text. If formatting fails
// (for example due to a cyclic container, depth exceeding [MaxDepth], or
// invalid UTF-8), String returns a diagnostic marker such as
// "<delin: depth limit exceeded>".
func (v Value) String() string {
	b, err := v.Format()
	if err != nil {
		return "<delin: " + err.Error() + ">"
	}
	return string(b)
}

// ToJSON validates v (UTF-8 and [MaxDepth]/cycles) and encodes v into compact
// single-line RFC 8259 JSON bytes.
func (v Value) ToJSON() ([]byte, error) {
	if err := v.validate(); err != nil {
		return nil, err
	}
	return encodeJSON(v), nil
}

// ToJSONIndent validates v (UTF-8 and [MaxDepth]/cycles) and encodes v into
// pretty-printed RFC 8259 JSON bytes using prefix and indent, matching
// encoding/json.MarshalIndent.
func (v Value) ToJSONIndent(prefix, indent string) ([]byte, error) {
	data, err := v.ToJSON()
	if err != nil {
		return nil, err
	}
	return indentJSON(data, prefix, indent)
}

// MarshalJSON implements encoding/json.Marshaler, encoding v as compact JSON.
func (v Value) MarshalJSON() ([]byte, error) {
	return v.ToJSON()
}

// UnmarshalJSON implements encoding/json.Unmarshaler using strict Delin JSON
// validation (unique keys, valid surrogates, Int128/Decimal bounds, MaxDepth).
func (v *Value) UnmarshalJSON(data []byte) error {
	value, err := ParseJSON(data)
	if err == nil {
		*v = value
	}
	return err
}

// Entry is a key-value pair in an insertion-order-preserving [Object].
type Entry struct {
	Key   string
	Value Value
}

// Object is an insertion-order-preserving map of unique string keys to Values.
// Copies of an initialized Object share mutations. Use Clone for a deep copy.
//
// Small objects scan linearly with zero auxiliary map overhead; larger objects
// maintain an internal lookup index so parsing and random access stay O(1)
// amortized per key. Read methods are nil-safe and treat a nil *Object as empty.
type Object struct {
	*core
}

// Embedding keeps entries accessible to the document and decoding paths
// while sharing the slice header and its index as a unit.
type core = objectCore

type objectCore struct {
	entries []Entry
	index   map[string]int
}

func newObject(capacity int) *Object {
	return &Object{core: &objectCore{entries: make([]Entry, 0, capacity)}}
}

// NewObject constructs an Object populated with entries in order.
// If duplicate keys are supplied, later values overwrite earlier ones while
// preserving the first key's position.
func NewObject(entries ...Entry) *Object {
	o := newObject(len(entries))
	for _, entry := range entries {
		o.Set(entry.Key, entry.Value)
	}
	return o
}

// Len returns the number of entries in o (0 if o is nil).
func (o *Object) Len() int {
	if o == nil || o.core == nil {
		return 0
	}
	return len(o.entries)
}

// Get looks up key in o and reports whether it was present.
func (o *Object) Get(key string) (Value, bool) {
	if i := o.find(key); i >= 0 {
		return o.entries[i].Value, true
	}
	return Value{}, false
}

// Has reports whether key is present in o.
func (o *Object) Has(key string) bool {
	return o.find(key) >= 0
}

// Set inserts or updates key with val. If key already exists, its value is
// replaced in place while preserving original insertion order; otherwise the
// entry is appended.
func (o *Object) Set(key string, val Value) {
	if o == nil {
		return
	}
	if o.core == nil {
		o.core = &objectCore{}
	}
	if i := o.find(key); i >= 0 {
		o.entries[i].Value = val
		return
	}
	o.entries = append(o.entries, Entry{Key: key, Value: val})
	if o.index != nil {
		o.index[key] = len(o.entries) - 1
	} else if len(o.entries) > 8 {
		o.index = make(map[string]int, len(o.entries))
		for i, entry := range o.entries {
			o.index[entry.Key] = i
		}
	}
}

// Delete removes key from o while preserving the relative order of remaining
// entries, and reports whether key was present.
func (o *Object) Delete(key string) bool {
	i := o.find(key)
	if i < 0 {
		return false
	}
	o.entries = slices.Delete(o.entries, i, i+1)
	if o.index != nil {
		delete(o.index, key)
		for ; i < len(o.entries); i++ {
			o.index[o.entries[i].Key] = i
		}
	}
	return true
}

// Entries returns a shallow copy of o's entries in insertion order.
func (o *Object) Entries() []Entry {
	if o == nil || o.core == nil {
		return nil
	}
	return slices.Clone(o.entries)
}

// All returns an iterator over key-value pairs in insertion order.
func (o *Object) All() iter.Seq2[string, Value] {
	return func(yield func(string, Value) bool) {
		if o == nil || o.core == nil {
			return
		}
		for _, entry := range o.entries {
			if !yield(entry.Key, entry.Value) {
				return
			}
		}
	}
}

// Equal reports whether o and other contain equal entries in the same order.
// A nil *Object is considered equal to an empty *Object.
func (o *Object) Equal(other *Object) bool {
	return Value{kind: KindObject, obj: o}.Equal(Value{kind: KindObject, obj: other})
}

// Clone returns a deep copy of o.
func (o *Object) Clone() *Object {
	return Value{kind: KindObject, obj: o}.Clone().obj
}

// MarshalJSON implements encoding/json.Marshaler with a value receiver so both
// Object and *Object encode as compact JSON in insertion order.
func (o Object) MarshalJSON() ([]byte, error) {
	return ObjectValue(&o).ToJSON()
}

// UnmarshalJSON implements encoding/json.Unmarshaler using strict Delin JSON
// validation, requiring a JSON object and preserving its member order.
func (o *Object) UnmarshalJSON(data []byte) error {
	if o == nil {
		return newError(ErrUnsupportedType, "cannot unmarshal into a nil *Object")
	}
	v, err := ParseJSON(data)
	if err != nil {
		return err
	}
	if v.kind != KindObject {
		return newError(ErrTypeMismatch, "expected a JSON object")
	}
	o.core = v.obj.core
	return nil
}

func (o *Object) find(key string) int {
	if o == nil || o.core == nil {
		return -1
	}
	if o.index != nil {
		if i, ok := o.index[key]; ok {
			return i
		}
		return -1
	}
	for i, entry := range o.entries {
		if entry.Key == key {
			return i
		}
	}
	return -1
}

// Distinguish overlapping slice views while detecting repeated containers
// on the current path. Siblings may share the same subtree.
type containerID struct {
	object *objectCore
	first  *Value
	length int
}

func (v Value) containerID() containerID {
	if v.obj != nil {
		return containerID{object: v.obj.core}
	}
	if len(v.arr) > 0 {
		return containerID{first: &v.arr[0], length: len(v.arr)}
	}
	return containerID{}
}

func (v Value) validate() error {
	return v.validatePath(make(map[containerID]bool))
}

func (v Value) validatePath(path map[containerID]bool) error {
	if v.kind == KindString && !utf8.ValidString(v.str) {
		return invalidUTF8()
	}
	if v.kind != KindObject && v.kind != KindArray {
		return nil
	}
	id := v.containerID()
	if path[id] {
		return newError(ErrUnsupportedType, "cyclic value")
	}
	if len(path) >= MaxDepth {
		return depthError()
	}
	path[id] = true
	for _, child := range v.arr {
		if err := child.validatePath(path); err != nil {
			return err
		}
	}
	for key, child := range v.obj.All() {
		if !utf8.ValidString(key) {
			return invalidUTF8()
		}
		if err := child.validatePath(path); err != nil {
			return err
		}
	}
	delete(path, id)
	return nil
}
