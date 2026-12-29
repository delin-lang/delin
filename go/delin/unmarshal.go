package delin

import (
	"encoding"
	"encoding/base64"
	"math"
	"math/big"
	"reflect"
)

// Unmarshaler is the interface implemented by types that can unmarshal a
// semantic Delin [Value] into themselves.
type Unmarshaler interface {
	UnmarshalDelin(v Value) error
}

// Unmarshal parses Delin (.dln) bytes and decodes the result into the value
// pointed to by v. If v is nil or not a pointer, Unmarshal returns an *Error
// with Kind [ErrUnsupportedType].
//
// Decoding precedence:
//  1. Built-in Delin types (*[Value], *[Object], *[Int128], *[Decimal]) and
//     *math/big.Int (from KindInt). To preserve comments, blank lines, and
//     folded key paths, use [ParseDocument] instead.
//  2. Types implementing [Unmarshaler].
//  3. Types implementing encoding.TextUnmarshaler (from KindString).
//  4. Standard Go reflection rules for pointers, interfaces, structs, maps,
//     slices, arrays, booleans, signed/unsigned integers, floats, and strings.
//
// Struct field tags & matching:
//   - Tag precedence matches [Marshal]: `delin:"..."` (via Lookup) takes
//     priority over `json:"..."`, falling back to the Go field name.
//   - Object keys match struct fields strictly by exact case-sensitive name
//     (matching Delin's case-sensitive unique-key rules), following
//     encoding/json embedded-struct promotion rules.
//   - Unknown object keys are ignored.
//
// Numeric and interface decoding rules:
//   - Signed/unsigned integer targets accept KindInt within the target bit
//     width and reject KindFloat (preserving Delin's int/float distinction).
//   - float32/float64 targets accept KindFloat (within finite target bounds)
//     and KindInt. [Decimal] targets require KindFloat; [Int128] targets
//     require KindInt.
//   - Decoding into any (nil interface{}) produces:
//     KindNull -> nil, KindBool -> bool,
//     KindInt -> int64 (if in range) else Int128,
//     KindFloat -> float64, KindString -> string,
//     KindArray -> []any, KindObject -> map[string]any.
func Unmarshal(data []byte, v any) error {
	val, err := Parse(data)
	if err != nil {
		return err
	}
	return UnmarshalValue(val, v)
}

// UnmarshalValue decodes an already-parsed semantic [Value] into the value
// pointed to by v using the same decoding rules as [Unmarshal].
func UnmarshalValue(val Value, v any) error {
	dst := reflect.ValueOf(v)
	if dst.Kind() != reflect.Pointer || dst.IsNil() {
		return newError(ErrUnsupportedType, "destination must be a non-nil pointer")
	}
	if err := val.validate(); err != nil {
		return err
	}
	return decodeValue(val, dst.Elem())
}

func mismatch(val Value, t reflect.Type) *Error {
	return newError(ErrTypeMismatch, "cannot decode "+val.kind.String()+" into "+t.String())
}

func decodeValue(val Value, dst reflect.Value) error {
	// A named pointer type can refer back to itself without consuming input.
	var seen map[reflect.Type]bool
	for dst.Kind() == reflect.Pointer {
		if val.IsNull() {
			dst.SetZero()
			return nil
		}
		if t := dst.Type(); t.Name() != "" {
			if seen[t] {
				return newError(ErrUnsupportedType, "recursive pointer type "+t.String())
			}
			if seen == nil {
				seen = make(map[reflect.Type]bool)
			}
			seen[t] = true
		}
		if dst.IsNil() {
			dst.Set(reflect.New(dst.Type().Elem()))
		}
		dst = dst.Elem()
	}
	var ptr any
	if dst.CanInterface() {
		ptr = dst.Addr().Interface()
	}
	if p, ok := ptr.(*Value); ok {
		*p = val
		return nil
	}
	if u, ok := ptr.(Unmarshaler); ok {
		return u.UnmarshalDelin(val)
	}
	if val.IsNull() {
		switch dst.Kind() {
		case reflect.Interface, reflect.Slice, reflect.Map:
			dst.SetZero()
		}
		return nil
	}
	switch p := ptr.(type) {
	case *Object:
		if val.kind != KindObject {
			return mismatch(val, dst.Type())
		}
		*p = *NewObject(val.obj.entries...)
		return nil
	case *Int128:
		if val.kind != KindInt {
			return mismatch(val, dst.Type())
		}
		*p = val.num
		return nil
	case *big.Int:
		if val.kind != KindInt {
			return mismatch(val, dst.Type())
		}
		p.Set(val.num.BigInt())
		return nil
	case *Decimal:
		d, ok := val.AsDecimal()
		if !ok {
			return mismatch(val, dst.Type())
		}
		*p = d
		return nil
	case encoding.TextUnmarshaler:
		if val.kind != KindString {
			return mismatch(val, dst.Type())
		}
		return p.UnmarshalText([]byte(val.str))
	}

	switch dst.Kind() {
	case reflect.Interface:
		if dst.NumMethod() != 0 {
			return mismatch(val, dst.Type())
		}
		dst.Set(reflect.ValueOf(decodeAny(val)))
	case reflect.Bool:
		b, ok := val.AsBool()
		if !ok {
			return mismatch(val, dst.Type())
		}
		dst.SetBool(b)
	case reflect.String:
		if val.kind != KindString {
			return mismatch(val, dst.Type())
		}
		dst.SetString(val.str)
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64:
		if val.kind != KindInt {
			return mismatch(val, dst.Type())
		}
		n, ok := val.AsInt64()
		if !ok || dst.OverflowInt(n) {
			return numberOutOfRange()
		}
		dst.SetInt(n)
	case reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64, reflect.Uintptr:
		if val.kind != KindInt {
			return mismatch(val, dst.Type())
		}
		n, ok := val.AsUint64()
		if !ok || dst.OverflowUint(n) {
			return numberOutOfRange()
		}
		dst.SetUint(n)
	case reflect.Float32, reflect.Float64:
		n, ok := val.AsFloat64()
		if !ok {
			return mismatch(val, dst.Type())
		}
		if dst.Kind() == reflect.Float32 && math.IsInf(float64(float32(n)), 0) {
			return numberOutOfRange()
		}
		dst.SetFloat(n)
	case reflect.Slice, reflect.Array:
		if dst.Kind() == reflect.Slice && dst.Type().Elem().Kind() == reflect.Uint8 && val.kind == KindString {
			b, err := base64.StdEncoding.DecodeString(val.str)
			if err != nil {
				return &Error{Kind: ErrTypeMismatch, Message: err.Error(), Err: err}
			}
			dst.SetBytes(b)
			return nil
		}
		if val.kind != KindArray {
			return mismatch(val, dst.Type())
		}
		n := len(val.arr)
		if dst.Kind() == reflect.Slice {
			if n == 0 {
				dst.Set(reflect.MakeSlice(dst.Type(), 0, 0))
			} else {
				dst.Grow(n - min(n, dst.Len()))
				dst.SetLen(n)
			}
		}
		for i := range min(n, dst.Len()) {
			if err := decodeValue(val.arr[i], dst.Index(i)); err != nil {
				return err
			}
		}
		if n < dst.Len() {
			dst.Slice(n, dst.Len()).Clear()
		}
	case reflect.Map:
		if val.kind != KindObject {
			return mismatch(val, dst.Type())
		}
		return decodeMap(val.obj, dst)
	case reflect.Struct:
		if val.kind != KindObject {
			return mismatch(val, dst.Type())
		}
		return decodeStruct(val.obj, dst)
	default:
		return newError(ErrUnsupportedType, "unsupported type "+dst.Type().String())
	}
	return nil
}

func decodeAny(val Value) any {
	switch val.kind {
	case KindBool:
		b, _ := val.AsBool()
		return b
	case KindInt:
		if n, ok := val.AsInt64(); ok {
			return n
		}
		return val.num
	case KindFloat:
		f, _ := val.AsFloat64()
		return f
	case KindString:
		return val.str
	case KindArray:
		arr := make([]any, len(val.arr))
		for i, child := range val.arr {
			arr[i] = decodeAny(child)
		}
		return arr
	case KindObject:
		obj := make(map[string]any, val.obj.Len())
		for k, child := range val.obj.All() {
			obj[k] = decodeAny(child)
		}
		return obj
	default:
		return nil
	}
}

func decodeMap(obj *Object, dst reflect.Value) error {
	kt := dst.Type().Key()
	text := reflect.TypeFor[encoding.TextUnmarshaler]()
	pointerKey := kt.Kind() == reflect.Pointer && kt.Implements(text)
	if kt.Kind() != reflect.String && !pointerKey && !reflect.PointerTo(kt).Implements(text) {
		return newError(ErrKeyMustBeString, "map keys must be strings or implement encoding.TextUnmarshaler")
	}
	if dst.IsNil() {
		dst.Set(reflect.MakeMapWithSize(dst.Type(), obj.Len()))
	}
	for name, child := range obj.All() {
		key := reflect.New(kt).Elem()
		if kt.Kind() == reflect.String {
			key.SetString(name)
		} else {
			receiver := key.Addr()
			if pointerKey {
				key.Set(reflect.New(kt.Elem()))
				receiver = key
			}
			if err := receiver.Interface().(encoding.TextUnmarshaler).UnmarshalText([]byte(name)); err != nil {
				return err
			}
		}
		elem := reflect.New(dst.Type().Elem()).Elem()
		if err := decodeValue(child, elem); err != nil {
			return err
		}
		dst.SetMapIndex(key, elem)
	}
	return nil
}

func decodeStruct(obj *Object, dst reflect.Value) error {
	for _, f := range structFields(dst.Type()) {
		child, ok := obj.Get(f.name)
		if !ok {
			continue
		}
		field := dst
		for _, i := range f.index {
			if field.Kind() == reflect.Pointer {
				if field.IsNil() {
					if !field.CanSet() {
						return newError(ErrUnsupportedType, "cannot allocate unexported embedded pointer "+field.Type().String())
					}
					field.Set(reflect.New(field.Type().Elem()))
				}
				field = field.Elem()
			}
			field = field.Field(i)
		}
		if !field.CanSet() {
			if child.IsNull() {
				continue
			}
			if field.Kind() == reflect.Pointer {
				if field.IsNil() {
					return newError(ErrUnsupportedType, "cannot set embedded pointer to unexported struct "+field.Type().String())
				}
				field = field.Elem()
			}
			if field.Kind() != reflect.Struct {
				continue
			}
		}
		if f.quoted && !child.IsNull() {
			if child.kind != KindString {
				return mismatch(child, field.Type())
			}
			scalar, err := ParseJSON([]byte(child.str))
			if err != nil || scalar.kind == KindObject || scalar.kind == KindArray {
				return newError(ErrTypeMismatch, "expected a quoted scalar for "+f.name)
			}
			child = scalar
		}
		if err := decodeValue(child, field); err != nil {
			return err
		}
	}
	return nil
}
