package delin

import (
	"encoding"
	"encoding/base64"
	"math/big"
	"reflect"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"
)

// Marshaler is the interface implemented by types that can marshal themselves
// into a semantic Delin [Value].
//
// Returning a [Value] directly avoids re-parsing custom subtrees and preserves
// exact numeric types, UTF-8 validation, and canonical layout of the enclosing
// document during [Marshal] and [MarshalValue].
type Marshaler interface {
	MarshalDelin() (Value, error)
}

// Marshal encodes a Go value into idiomatic, canonical Delin (.dln) bytes.
//
// Encoding precedence:
//  1. Built-in Delin types ([Value], [*Object], [Int128], [Decimal]) and
//     [*math/big.Int] (encoded as exact KindInt within Int128 bounds).
//  2. Types implementing [Marshaler].
//  3. Types implementing encoding.TextMarshaler (encoded as KindString).
//  4. Standard Go reflection rules for pointers, interfaces, structs, maps,
//     slices, arrays, booleans, signed/unsigned integers, finite floats, and
//     strings.
//
// Struct field tags:
//   - If a field declares a `delin:"..."` tag (checked via StructTag.Lookup),
//     only the `delin` tag is used.
//   - Otherwise, if the field declares a `json:"..."` tag, the `json` tag is
//     used so existing Go structs work without modification.
//   - Supported tag forms match encoding/json: "-", "-,", "name", ",omitempty",
//     ",omitzero" (honoring IsZero() bool), and ",string".
//   - Anonymous (embedded) struct fields follow encoding/json promotion rules.
//
// Go map keys must have underlying kind string or implement
// encoding.TextMarshaler and are sorted lexicographically for deterministic
// output (use [*Object] to preserve insertion order). Non-finite floats
// (NaN/±Inf) return *Error with Kind [ErrNonFiniteFloat]; invalid UTF-8
// strings, pointer cycles, or nesting beyond [MaxDepth] return an error.
func Marshal(v any) ([]byte, error) {
	val, err := MarshalValue(v)
	if err != nil {
		return nil, err
	}
	return renderValue(val), nil
}

// MarshalCompact encodes v like [Marshal] on one line with folded key paths
// and no trailing newline.
func MarshalCompact(v any) ([]byte, error) {
	val, err := MarshalValue(v)
	if err != nil {
		return nil, err
	}
	return renderValueCompact(val), nil
}

// MarshalValue converts a Go value into a semantic [Value] using the same
// type, interface, and struct-tag rules as [Marshal].
func MarshalValue(v any) (Value, error) {
	val, err := make(encodePath).encode(reflect.ValueOf(v), 0)
	if err != nil {
		return Value{}, err
	}
	// Validate the complete tree so custom and built-in subtrees share the enclosing depth budget.
	if err := val.validate(); err != nil {
		return Value{}, err
	}
	return val, nil
}

type visit struct {
	typ    reflect.Type
	ptr    uintptr
	length int
}

type encodePath map[visit]bool

func (path encodePath) encode(v reflect.Value, depth int) (Value, error) {
	for v.Kind() == reflect.Interface {
		v = v.Elem()
	}
	if !v.IsValid() || v.Kind() == reflect.Pointer && v.IsNil() {
		return NullValue(), nil
	}

	if v.CanInterface() {
		x := v.Interface()
		switch n := x.(type) {
		case Value:
			return n, nil
		case *Object:
			return ObjectValue(n), nil
		case Object:
			return ObjectValue(n.Clone()), nil
		case Int128:
			return IntValue(n), nil
		case Decimal:
			return FloatValue(n), nil
		case big.Int:
			return encodeBigInt(&n)
		case *big.Int:
			return encodeBigInt(n)
		}
		if v.Kind() != reflect.Pointer && v.CanAddr() {
			x = v.Addr().Interface()
		}
		switch m := x.(type) {
		case Marshaler:
			return m.MarshalDelin()
		case encoding.TextMarshaler:
			b, err := m.MarshalText()
			if err != nil {
				return Value{}, err
			}
			return StringValue(string(b)), nil
		}
	}

	switch v.Kind() {
	case reflect.Bool:
		return BoolValue(v.Bool()), nil
	case reflect.String:
		return StringValue(v.String()), nil
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64:
		return Int64Value(v.Int()), nil
	case reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64, reflect.Uintptr:
		return Uint64Value(v.Uint()), nil
	case reflect.Float32, reflect.Float64:
		d, err := NewDecimal(v.Float())
		if err != nil {
			return Value{}, err
		}
		return FloatValue(d), nil
	case reflect.Slice, reflect.Map:
		if v.IsNil() {
			return NullValue(), nil
		}
		if v.Kind() == reflect.Slice && v.Type().Elem().Kind() == reflect.Uint8 {
			p := reflect.PointerTo(v.Type().Elem())
			if !p.Implements(reflect.TypeFor[Marshaler]()) && !p.Implements(reflect.TypeFor[encoding.TextMarshaler]()) {
				return StringValue(base64.StdEncoding.EncodeToString(v.Bytes())), nil
			}
		}
	case reflect.Pointer, reflect.Array, reflect.Struct:
	default:
		return Value{}, newError(ErrUnsupportedType, "unsupported type "+v.Type().String())
	}

	if v.Kind() == reflect.Pointer || v.Kind() == reflect.Map || v.Kind() == reflect.Slice && v.Len() > 0 {
		id := visit{typ: v.Type(), ptr: v.Pointer()}
		if v.Kind() == reflect.Slice {
			id.length = v.Len()
		}
		if path[id] {
			return Value{}, newError(ErrUnsupportedType, "cyclic value")
		}
		path[id] = true
		defer delete(path, id)
	}
	if v.Kind() == reflect.Pointer {
		return path.encode(v.Elem(), depth)
	}
	if depth >= MaxDepth {
		return Value{}, depthError()
	}
	switch v.Kind() {
	case reflect.Struct:
		obj := NewObject()
		for _, f := range structFields(v.Type()) {
			field, err := v.FieldByIndexErr(f.index)
			if err != nil || f.omitEmpty && emptyField(field) || f.omitZero && zeroField(field) {
				continue
			}
			child, err := path.encode(field, depth+1)
			if err != nil {
				return Value{}, err
			}
			if f.quoted && !child.IsNull() && child.kind <= KindString {
				b, err := child.ToJSON()
				if err != nil {
					return Value{}, err
				}
				child = StringValue(string(b))
			}
			obj.Set(f.name, child)
		}
		return ObjectValue(obj), nil
	case reflect.Map:
		return path.encodeMap(v, depth+1)
	default:
		arr := make([]Value, v.Len())
		for i := range arr {
			child, err := path.encode(v.Index(i), depth+1)
			if err != nil {
				return Value{}, err
			}
			arr[i] = child
		}
		return ArrayValue(arr), nil
	}
}

func encodeBigInt(n *big.Int) (Value, error) {
	i, ok := Int128FromBigInt(n)
	if !ok {
		return Value{}, numberOutOfRange()
	}
	return IntValue(i), nil
}

func (path encodePath) encodeMap(v reflect.Value, depth int) (Value, error) {
	kt := v.Type().Key()
	if kt.Kind() != reflect.String && !kt.Implements(reflect.TypeFor[encoding.TextMarshaler]()) {
		return Value{}, newError(ErrKeyMustBeString, "map keys must be strings or implement encoding.TextMarshaler")
	}
	type member struct {
		name  string
		value reflect.Value
	}
	members := make([]member, 0, v.Len())
	for it := v.MapRange(); it.Next(); {
		k := it.Key()
		for k.Kind() == reflect.Interface {
			if k.IsNil() {
				return Value{}, newError(ErrKeyMustBeString, "nil map key")
			}
			k = k.Elem()
		}
		var name string
		if k.Kind() == reflect.String {
			name = k.String()
		} else if k.Kind() != reflect.Pointer || !k.IsNil() {
			b, err := k.Interface().(encoding.TextMarshaler).MarshalText()
			if err != nil {
				return Value{}, err
			}
			name = string(b)
		}
		if !utf8.ValidString(name) {
			return Value{}, invalidUTF8()
		}
		members = append(members, member{name, it.Value()})
	}
	slices.SortFunc(members, func(a, b member) int { return strings.Compare(a.name, b.name) })
	obj := NewObject()
	for _, m := range members {
		if obj.Has(m.name) {
			return Value{}, &Error{Kind: ErrDuplicateKey, Key: m.name, Message: "duplicate map key " + m.name}
		}
		child, err := path.encode(m.value, depth)
		if err != nil {
			return Value{}, err
		}
		obj.Set(m.name, child)
	}
	return ObjectValue(obj), nil
}

func emptyField(v reflect.Value) bool {
	switch v.Kind() {
	case reflect.Array, reflect.Map, reflect.Slice, reflect.String:
		return v.Len() == 0
	case reflect.Struct:
		return false
	default:
		return v.IsZero()
	}
}

func zeroField(v reflect.Value) bool {
	type zeroer interface{ IsZero() bool }
	if v.Kind() == reflect.Pointer && v.IsNil() {
		return true
	}
	if v.Kind() == reflect.Interface {
		if v.IsNil() || !v.Type().Implements(reflect.TypeFor[zeroer]()) {
			return v.IsNil()
		}
		if e := v.Elem(); e.Kind() == reflect.Pointer && e.IsNil() {
			return true
		}
	}
	if !v.CanInterface() {
		return v.IsZero()
	}
	if z, ok := v.Interface().(zeroer); ok {
		return z.IsZero()
	}
	if reflect.PointerTo(v.Type()).Implements(reflect.TypeFor[zeroer]()) {
		if !v.CanAddr() {
			tmp := reflect.New(v.Type()).Elem()
			tmp.Set(v)
			v = tmp
		}
		return v.Addr().Interface().(zeroer).IsZero()
	}
	return v.IsZero()
}

type structField struct {
	name                                string
	index                               []int
	tagged, omitEmpty, omitZero, quoted bool
}

// Walk in declaration order. Keep competing paths through the same embedded
// type distinct, but stop recursive embedding on the current path.
func structFields(t reflect.Type) []structField {
	var fields []structField
	active := make(map[reflect.Type]bool)
	var walk func(reflect.Type, []int)
	walk = func(t reflect.Type, prefix []int) {
		if active[t] {
			return
		}
		active[t] = true
		defer delete(active, t)
		for i := range t.NumField() {
			sf := t.Field(i)
			typ := sf.Type
			if typ.Kind() == reflect.Pointer {
				typ = typ.Elem()
			}
			if !sf.IsExported() && !(sf.Anonymous && typ.Kind() == reflect.Struct) {
				continue
			}
			tag, ok := sf.Tag.Lookup("delin")
			if !ok {
				tag, _ = sf.Tag.Lookup("json")
			}
			if tag == "-" {
				continue
			}
			name, opts, _ := strings.Cut(tag, ",")
			for _, r := range name {
				if !unicode.IsLetter(r) && !unicode.IsDigit(r) && !strings.ContainsRune("!#$%&()*+-./:;<=>?@[]^_{|}~ ", r) {
					name = ""
					break
				}
			}
			index := append(slices.Clone(prefix), i)
			if sf.Anonymous && typ.Kind() == reflect.Struct && name == "" {
				walk(typ, index)
				continue
			}
			f := structField{name: name, index: index, tagged: name != ""}
			if name == "" {
				f.name = sf.Name
			}
			for opt := range strings.SplitSeq(opts, ",") {
				switch opt {
				case "omitempty":
					f.omitEmpty = true
				case "omitzero":
					f.omitZero = true
				case "string":
					k := typ.Kind()
					f.quoted = k == reflect.String || k >= reflect.Bool && k <= reflect.Float64
				}
			}
			fields = append(fields, f)
		}
	}
	walk(t, nil)
	// A tie remains ambiguous until a shallower or explicitly named field wins.
	best := make(map[string]*structField)
	ambiguous := make(map[string]bool)
	for i := range fields {
		f := &fields[i]
		prev := best[f.name]
		switch {
		case prev == nil || len(f.index) < len(prev.index) || len(f.index) == len(prev.index) && f.tagged && !prev.tagged:
			best[f.name] = f
			ambiguous[f.name] = false
		case len(f.index) == len(prev.index) && f.tagged == prev.tagged:
			ambiguous[f.name] = true
		}
	}
	out := fields[:0]
	for i, f := range fields {
		if best[f.name] == &fields[i] && !ambiguous[f.name] {
			out = append(out, f)
		}
	}
	return out
}
