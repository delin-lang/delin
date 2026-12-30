package delin

import (
	"encoding"
	"errors"
	"math"
	"math/big"
	"net/netip"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"
)

func requireNoError(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func requireKind(t *testing.T, err error, want ErrorKind) {
	t.Helper()
	if !errors.Is(err, want) {
		t.Fatalf("got %v, want %v", err, want)
	}
}

func TestCompact(t *testing.T) {
	for _, tc := range []struct{ json, want string }{
		{`{"server":{"tls":{"cert":"/a"}},"items":[{"id":1,"ok":true},{"id":2,"ok":false}]}`, `server.tls.cert:"/a",items:[{id:1,ok:true},{id:2,ok:false}]`},
		{`{"a":{"b":{}},"k":{"a":1,"b":2},"$x-y":[]}`, `a.b:{},k:{a:1,b:2},$x-y:[]`},
		{`{"a.b":{"":"x\ny"}}`, `"a.b"."":"x\ny"`},
		{`[{"a":{"b":1}}]`, `[{a.b:1}]`},
		{`{}`, `{}`},
		{`true`, `true`},
	} {
		got, err := FromJSONCompact([]byte(tc.json))
		requireNoError(t, err)
		if string(got) != tc.want {
			t.Errorf("FromJSONCompact(%s) = %s, want %s", tc.json, got, tc.want)
		}
	}
	got, err := MarshalCompact(map[string]any{"a": map[string]int{"b": 1}})
	requireNoError(t, err)
	if string(got) != "a.b:1" {
		t.Errorf("MarshalCompact = %s, want a.b:1", got)
	}
}

func TestCompactFixtures(t *testing.T) {
	for _, path := range fixtures(t, "valid") {
		t.Run(path, func(t *testing.T) {
			src := fixture(t, path)
			value, err := Parse(src)
			requireNoError(t, err)
			compact, err := MarshalCompact(value)
			requireNoError(t, err)
			json, err := ToJSON(src)
			requireNoError(t, err)
			if strings.ContainsAny(string(compact), "\n\r") || len(compact) > len(json) {
				t.Errorf("unexpected compact layout %q", compact)
			}
			got, err := Parse(compact)
			requireNoError(t, err)
			if !got.Equal(value) {
				t.Errorf("compact round trip changed value: %s", compact)
			}
		})
	}
}

func TestInt128(t *testing.T) {
	const maxText = "170141183460469231731687303715884105727"
	const limit = "170141183460469231731687303715884105728"
	const below = "-170141183460469231731687303715884105729"
	for _, tc := range []struct {
		text string
		want Int128
	}{
		{"-" + limit, MinInt128()}, {"-9223372036854775808", Int128FromInt64(math.MinInt64)},
		{"-0", Int128{}}, {"18446744073709551615", Int128FromUint64(math.MaxUint64)}, {maxText, MaxInt128()},
	} {
		t.Run(tc.text, func(t *testing.T) {
			n, err := ParseInt128(tc.text)
			requireNoError(t, err)
			ref, _ := new(big.Int).SetString(tc.text, 10)
			if n != tc.want || n.String() != ref.String() {
				t.Fatalf("parsed %s, want %s", n, ref)
			}
			if got, ok := Int128FromBigInt(ref); !ok || got != n {
				t.Errorf("from big.Int = %s, %v", got, ok)
			}
			if got, ok := n.Int64(); ok != ref.IsInt64() || ok && got != ref.Int64() {
				t.Errorf("Int64 = %d, %v", got, ok)
			}
			if got, ok := n.Uint64(); ok != ref.IsUint64() || ok && got != ref.Uint64() {
				t.Errorf("Uint64 = %d, %v", got, ok)
			}
			if f, _ := ref.Float64(); n.Float64() != f {
				t.Errorf("Float64 = %g, want %g", n.Float64(), f)
			}
			if n.Sign() != ref.Sign() || n.IsZero() != (ref.Sign() == 0) || n.Cmp(Int128FromInt64(-1)) != ref.Cmp(big.NewInt(-1)) {
				t.Error("incorrect sign or ordering")
			}
			data, err := n.MarshalJSON()
			requireNoError(t, err)
			var decoded Int128
			requireNoError(t, decoded.UnmarshalJSON(data))
			if string(data) != ref.String() || decoded != n {
				t.Errorf("JSON %s decoded to %s", data, decoded)
			}
		})
	}
	if _, ok := Int128FromBigInt(nil); ok {
		t.Error("accepted nil")
	}
	for _, s := range []string{limit, below} {
		ref, _ := new(big.Int).SetString(s, 10)
		if _, ok := Int128FromBigInt(ref); ok {
			t.Errorf("accepted %s", s)
		}
		_, err := ParseInt128(s)
		requireKind(t, err, ErrNumberOutOfRange)
	}
	for _, s := range []string{"", "+1", "01", "1.0", "-"} {
		_, err := ParseInt128(s)
		requireKind(t, err, ErrInvalidNumber)
	}
}

func TestDecimal(t *testing.T) {
	for _, f := range []float64{math.NaN(), math.Inf(1), math.Inf(-1)} {
		_, err := NewDecimal(f)
		requireKind(t, err, ErrNonFiniteFloat)
	}
	neg, err := NewDecimal(math.Copysign(0, -1))
	requireNoError(t, err)
	var zero Decimal
	if !math.Signbit(neg.Float64()) || neg != zero || neg.Cmp(zero) != 0 || !neg.IsZero() {
		t.Error("incorrect signed zero semantics")
	}
	if !FloatValue(neg).Equal(FloatValue(zero)) || FloatValue(zero).Equal(Int64Value(0)) {
		t.Error("incorrect numeric equality")
	}
	for _, tc := range []struct {
		f    float64
		want string
	}{
		{neg.Float64(), "0.0"}, {1e16, "1e16"}, {1e15, "1000000000000000.0"},
		{129.0 / (1 << 21), "6.151199340820313e-5"}, {1.0 + 0x1p-52, "1.0000000000000002"},
		{1e-4, "0.0001"}, {1e-5, "1e-5"}, {math.SmallestNonzeroFloat64, "5e-324"}, {math.MaxFloat64, "1.7976931348623157e308"},
	} {
		d, err := NewDecimal(tc.f)
		requireNoError(t, err)
		data, err := d.MarshalJSON()
		requireNoError(t, err)
		var decoded Decimal
		requireNoError(t, decoded.UnmarshalJSON(data))
		if d.String() != tc.want || string(data) != tc.want || decoded != d {
			t.Errorf("%g: string %q, JSON %q, decoded %v, want %s", tc.f, d, data, decoded, tc.want)
		}
	}
	requireKind(t, zero.UnmarshalJSON([]byte("1e999")), ErrNumberOutOfRange)
	prefix := "0." + strings.Repeat("0", 9999) + "1e"
	for _, parse := range []func([]byte) (Value, error){Parse, ParseJSON} {
		_, err := parse([]byte(prefix + "100000"))
		requireKind(t, err, ErrNumberOutOfRange)
		v, err := parse([]byte(prefix + "10000"))
		requireNoError(t, err)
		if d, ok := v.AsDecimal(); !ok || d.Float64() != 1 {
			t.Errorf("parsed %v, want 1.0", v)
		}
	}
}

func TestObjectOrder(t *testing.T) {
	o := NewObject()
	o.Set("z", Int64Value(1))
	o.Set("a", Int64Value(2))
	o.Set("z", Int64Value(3))
	var keys []string
	for k := range o.All() {
		keys = append(keys, k)
	}
	if !slices.Equal(keys, []string{"z", "a"}) {
		t.Fatalf("keys = %q", keys)
	}
	clone := o.Clone()
	if !clone.Delete("z") {
		t.Fatal("failed to delete z")
	}
	clone.Set("z", Int64Value(3))
	if clone.Equal(o) {
		t.Error("reinserted key should move to the end")
	}
	data, err := o.MarshalJSON()
	requireNoError(t, err)
	if string(data) != "{\"z\":3,\"a\":2}" {
		t.Fatalf("JSON = %s", data)
	}
	var decoded Object
	requireNoError(t, decoded.UnmarshalJSON(data))
	if !decoded.Equal(o) {
		t.Error("JSON changed object order or values")
	}
	requireKind(t, decoded.UnmarshalJSON([]byte("{\"a\":1,\"a\":2}")), ErrDuplicateKey)

	for _, key := range []string{"b", "c", "d", "e", "f", "g", "h"} {
		o.Set(key, NullValue())
	}
	copyObj := *o
	snapshot, err := MarshalValue(*o)
	requireNoError(t, err)
	o.Set("extra", BoolValue(true))
	if v, ok := copyObj.Get("extra"); !ok || !v.Equal(BoolValue(true)) || copyObj.Len() != o.Len() {
		t.Error("object copy missed the inserted key")
	}
	if _, ok := snapshot.Get("extra"); ok {
		t.Error("marshaled object picked up a later insertion")
	}
}

func TestInvalidValues(t *testing.T) {
	deep := NullValue()
	for range MaxDepth {
		deep = ArrayValue([]Value{deep})
	}
	_, err := Marshal(deep)
	requireNoError(t, err)
	obj := NewObject()
	obj.Set("self", ObjectValue(obj))
	arr := make([]Value, 1)
	arr[0] = ArrayValue(arr)
	for _, v := range []Value{arr[0], ObjectValue(obj)} {
		if !v.Equal(v) || !v.Clone().Equal(v) {
			t.Errorf("cyclic %v differs from itself or its clone", v.Kind())
		}
	}
	for _, tc := range []struct {
		v    Value
		want ErrorKind
	}{
		{StringValue("\xff"), ErrInvalidUTF8}, {ArrayValue([]Value{deep}), ErrDepthLimitExceeded},
		{ObjectValue(obj), ErrUnsupportedType}, {arr[0], ErrUnsupportedType},
	} {
		_, err := Marshal(tc.v)
		requireKind(t, err, tc.want)
		if got := tc.v.String(); got != "<delin: "+err.Error()+">" {
			t.Errorf("String = %q", got)
		}
	}
}

func TestStandaloneCR(t *testing.T) {
	for _, parse := range []func([]byte) (Value, error){Parse, ParseJSON} {
		_, err := parse([]byte("{\"a\":1,\r\"b\":2}"))
		requireNoError(t, err)
		_, err = parse([]byte("{\r\n\"a\":1,\r\"a\":2}"))
		requireKind(t, err, ErrDuplicateKey)
		var e *Error
		if !errors.As(err, &e) || e.Span != (Span{10, 13, 2, 8}) ||
			e.snippet != " at 2:8\n2 | \"a\":1, \"a\":2}\n  |        ^^^" {
			t.Fatalf("unexpected diagnostic: %v", err)
		}
		_, err = parse([]byte("\"a\r\nb\""))
		requireKind(t, err, ErrControlChar)
		if !errors.As(err, &e) || e.Span != (Span{2, 3, 1, 3}) {
			t.Fatalf("unexpected diagnostic: %v", err)
		}
	}
	for src, want := range map[string]Span{
		"a: 1 # note\rb: 2": {11, 12, 1, 12},
		"\\\\one\r\\\\two":  {5, 6, 1, 6},
	} {
		_, err := Parse([]byte(src))
		requireKind(t, err, ErrControlChar)
		var e *Error
		if !errors.As(err, &e) || e.Span != want || e.Message != "unescaped control character U+000D" {
			t.Fatalf("unexpected diagnostic: %v", err)
		}
	}
	value, err := Parse([]byte("\\\\one\r\n\r\\\\two"))
	requireNoError(t, err)
	if !value.Equal(StringValue("one\ntwo")) {
		t.Fatalf("unexpected block: %v", value)
	}
}

func TestConflictDiagnostics(t *testing.T) {
	_, err := Parse([]byte("id: 1\r\n  id: 2\nnext: 3"))
	requireKind(t, err, ErrDuplicateKey)
	var e *Error
	if !errors.As(err, &e) || e.Previous != (Span{0, 2, 1, 1}) || e.Span != (Span{9, 11, 2, 3}) {
		t.Fatalf("unexpected spans: %v", err)
	}
	want := e.Message + " at 2:3\n2 |   id: 2\n  |   ^^\nnote: previous definition here at 1:1\n1 | id: 1\n  | ^^"
	if err.Error() != want {
		t.Errorf("got %q, want %q", err, want)
	}
	merged := e.Span.Merge(e.Previous)
	if !merged.IsValid() || merged != (Span{0, 11, 1, 1}) || merged.String() != "1:1" || merged.Merge(Span{}) != merged {
		t.Errorf("merged span = %#v", merged)
	}
	_, err = Parse([]byte("a: 1\na.b: 2"))
	requireKind(t, err, ErrPathConflict)
	_, err = Parse([]byte("a: {}\na.b: 2"))
	requireKind(t, err, ErrReopenedExplicitObject)
}

type optionalCount int

func (n optionalCount) IsZero() bool { return n == -1 }

func TestStructFields(t *testing.T) {
	type Embedded struct {
		ID int `json:"id"`
	}
	type config struct {
		Embedded
		Name  string        `delin:"name" json:"alias"`
		Skip  int           `delin:"-"`
		Dash  int           `delin:"-,"`
		Empty []int         `delin:",omitempty"`
		Count optionalCount `delin:",omitzero"`
		Port  int           `delin:"port,string"`
	}
	in := config{Embedded: Embedded{7}, Name: "app", Skip: 5, Dash: 1, Empty: []int{}, Count: -1, Port: 80}
	v, err := MarshalValue(in)
	requireNoError(t, err)
	want, err := ParseJSON([]byte(`{"id":7,"name":"app","-":1,"port":"80"}`))
	requireNoError(t, err)
	if !v.Equal(want) {
		t.Fatalf("encoded %v, want %v", v, want)
	}
	var got config
	requireNoError(t, UnmarshalValue(v, &got))
	requireNoError(t, Unmarshal([]byte(`{"ID":9,"Name":"other","alias":"other","Skip":8}`), &got))
	if !reflect.DeepEqual(got, config{Embedded: Embedded{7}, Name: "app", Dash: 1, Port: 80}) {
		t.Errorf("decoded %+v", got)
	}

	type hidden struct{ Port int }
	type outer struct {
		hidden `json:"server"`
	}
	server := outer{hidden{8080}}
	data, err := Marshal(server)
	requireNoError(t, err)
	var decoded outer
	requireNoError(t, Unmarshal(data, &decoded))
	if decoded != server {
		t.Errorf("decoded %+v, want %+v", decoded, server)
	}
}

type shifted int

func (n shifted) MarshalDelin() (Value, error) { return Int64Value(int64(n) + 1), nil }
func (n *shifted) UnmarshalDelin(v Value) error {
	i, ok := v.AsInt64()
	if !ok {
		return ErrTypeMismatch
	}
	*n = shifted(i - 1)
	return nil
}

func TestMarshalTypes(t *testing.T) {
	type record struct {
		Custom shifted
		IP     netip.Addr
		Number Int128
		Ratio  Decimal
		Big    *big.Int
		Raw    Value
		Object *Object
		Data   []byte
	}
	ratio, err := NewDecimal(1.5)
	requireNoError(t, err)
	in := record{4, netip.MustParseAddr("::1"), MaxInt128(), ratio, MinInt128().BigInt(), BoolValue(true), NewObject(Entry{"a", Int64Value(2)}), []byte{255, 0}}
	data, err := Marshal(in)
	requireNoError(t, err)
	v, err := Parse(data)
	requireNoError(t, err)
	want, err := ParseJSON([]byte(`{"Custom":5,"IP":"::1","Number":170141183460469231731687303715884105727,"Ratio":1.5,"Big":-170141183460469231731687303715884105728,"Raw":true,"Object":{"a":2},"Data":"/wA="}`))
	requireNoError(t, err)
	if !v.Equal(want) {
		t.Fatalf("encoded %v, want %v", v, want)
	}
	var got record
	requireNoError(t, Unmarshal(data, &got))
	if !reflect.DeepEqual(got, in) {
		t.Errorf("decoded %+v, want %+v", got, in)
	}
}

func TestMapAndInterface(t *testing.T) {
	_, err := MarshalValue(map[encoding.TextMarshaler]int{(*time.Time)(nil): 1})
	requireNoError(t, err)
	v, err := MarshalValue(map[string]any{"z": MaxInt128(), "a": []any{1, 2.5}})
	requireNoError(t, err)
	obj, _ := v.AsObject()
	if !slices.EqualFunc(obj.Entries(), []string{"a", "z"}, func(e Entry, key string) bool { return e.Key == key }) {
		t.Errorf("unsorted map: %v", v)
	}
	var got any
	requireNoError(t, UnmarshalValue(v, &got))
	want := map[string]any{"a": []any{int64(1), 2.5}, "z": MaxInt128()}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("decoded %#v, want %#v", got, want)
	}
}

func TestConversionErrors(t *testing.T) {
	_, err := MarshalValue(map[int]string{1: "one"})
	requireKind(t, err, ErrKeyMustBeString)
	_, err = Marshal("\xff")
	requireKind(t, err, ErrInvalidUTF8)
	cycle := map[string]any{}
	cycle["self"] = cycle
	_, err = MarshalValue(cycle)
	requireKind(t, err, ErrUnsupportedType)
	requireKind(t, Unmarshal([]byte("1.0"), new(int)), ErrTypeMismatch)
	requireKind(t, UnmarshalValue(Int64Value(1), new(Decimal)), ErrTypeMismatch)
	requireKind(t, UnmarshalValue(Int64Value(256), new(uint8)), ErrNumberOutOfRange)
}
