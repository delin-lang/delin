package delin

import (
	"cmp"
	"math"
	"math/big"
	"math/bits"
	"strconv"
	"strings"
)

// Int128 is an exact, immutable, signed 128-bit two's-complement integer
// value type covering [-2^127, 2^127 - 1].
//
// It represents every Delin integer literal losslessly, including the full
// range of both int64 and uint64 without heap allocation. The zero value of
// Int128 is 0, and Int128 values are directly comparable with == and !=.
type Int128 struct {
	hi int64
	lo uint64
}

// MinInt128 returns the minimum signed 128-bit integer (-2^127).
func MinInt128() Int128 {
	return Int128{hi: math.MinInt64}
}

// MaxInt128 returns the maximum signed 128-bit integer (2^127 - 1).
func MaxInt128() Int128 {
	return Int128{hi: math.MaxInt64, lo: math.MaxUint64}
}

// Int128FromInt64 converts an int64 to an exact Int128.
func Int128FromInt64(v int64) Int128 {
	return Int128{hi: v >> 63, lo: uint64(v)}
}

// Int128FromUint64 converts a uint64 to an exact Int128.
func Int128FromUint64(v uint64) Int128 {
	return Int128{lo: v}
}

// Int128FromBigInt converts a *big.Int to an Int128, returning (0, false) if
// v is nil or outside [MinInt128(), MaxInt128()].
func Int128FromBigInt(v *big.Int) (Int128, bool) {
	if v == nil || v.BitLen() > 128 {
		return Int128{}, false
	}
	var high big.Int
	high.Rsh(v, 64)
	if !high.IsInt64() {
		return Int128{}, false
	}
	var low big.Int
	low.And(v, new(big.Int).SetUint64(math.MaxUint64))
	return Int128{hi: high.Int64(), lo: low.Uint64()}, true
}

// ParseInt128 parses a base-10 signed integer string (optional leading '-',
// ASCII digits with no leading zeros except "0") into an Int128.
// It returns *Error with Kind ErrInvalidNumber or ErrNumberOutOfRange on failure.
func ParseInt128(s string) (Int128, error) {
	digits, negative := strings.CutPrefix(s, "-")
	if digits == "" || len(digits) > 1 && digits[0] == '0' {
		return Int128{}, invalidNumber()
	}
	for i := range len(digits) {
		if !isDigit(rune(digits[i])) {
			return Int128{}, invalidNumber()
		}
	}
	v, ok := parseMagnitude(digits, negative)
	if !ok {
		return Int128{}, numberOutOfRange()
	}
	return v, nil
}

// Int64 returns the value as an int64 and reports whether it fits in int64.
func (i Int128) Int64() (int64, bool) {
	v := int64(i.lo)
	if i.hi != v>>63 {
		return 0, false
	}
	return v, true
}

// Uint64 returns the value as a uint64 and reports whether it fits in uint64.
func (i Int128) Uint64() (uint64, bool) {
	if i.hi != 0 {
		return 0, false
	}
	return i.lo, true
}

// Float64 converts i to an IEEE 754 float64 (rounding if |i| > 2^53).
func (i Int128) Float64() float64 {
	if i.hi == 0 {
		return float64(i.lo)
	}
	if v, ok := i.Int64(); ok {
		return float64(v)
	}
	v, _ := i.BigInt().Float64()
	return v
}

// BigInt returns a newly allocated *big.Int equal to i.
func (i Int128) BigInt() *big.Int {
	n := big.NewInt(i.hi)
	n.Lsh(n, 64)
	return n.Add(n, new(big.Int).SetUint64(i.lo))
}

// Cmp compares i and other, returning -1 if i < other, 0 if i == other,
// or +1 if i > other.
func (i Int128) Cmp(other Int128) int {
	if i.hi != other.hi {
		return cmp.Compare(i.hi, other.hi)
	}
	return cmp.Compare(i.lo, other.lo)
}

// Sign returns -1 if i < 0, 0 if i == 0, or +1 if i > 0.
func (i Int128) Sign() int {
	return i.Cmp(Int128{})
}

// IsZero reports whether i equals zero.
func (i Int128) IsZero() bool {
	return i == (Int128{})
}

// String formats i as a canonical base-10 decimal integer string.
func (i Int128) String() string {
	if i.hi == 0 {
		return strconv.FormatUint(i.lo, 10)
	}
	if v, ok := i.Int64(); ok {
		return strconv.FormatInt(v, 10)
	}
	negative := i.hi < 0
	if negative {
		i = i.negate()
	}
	var buf [40]byte
	pos := len(buf)
	hi, lo := uint64(i.hi), i.lo
	for hi != 0 || lo != 0 {
		var rem uint64
		lo, rem = bits.Div64(hi%10, lo, 10)
		hi /= 10
		pos--
		buf[pos] = '0' + byte(rem)
	}
	if negative {
		pos--
		buf[pos] = '-'
	}
	return string(buf[pos:])
}

// MarshalJSON encodes i as an exact RFC 8259 JSON integer number token.
func (i Int128) MarshalJSON() ([]byte, error) {
	return []byte(i.String()), nil
}

// UnmarshalJSON decodes an RFC 8259 JSON integer number token into i.
func (i *Int128) UnmarshalJSON(data []byte) error {
	v, err := ParseInt128(string(data))
	if err == nil {
		*i = v
	}
	return err
}

// Decimal is a finite IEEE 754 double-precision floating-point value.
//
// Invariants:
//   - Never holds NaN, +Inf, or -Inf.
//   - Retains the parsed finite float64 (including the -0.0 sign bit, matching
//     Rust/Python/JS parse parity and encoding/json), while Go's == operator,
//     map keys, [Decimal.Cmp], [Value.Equal], [Decimal.String], and
//     [Decimal.MarshalJSON] all normalize -0.0 and +0.0 as equal (0.0).
//   - String() always emits a shortest lossless roundtrip RFC 8259 number that
//     contains '.' or 'e' (never re-parsing as an integer), formatting ±0.0 as
//     "0.0", using scientific notation without '+' in positive exponents when
//     |v| >= 1e16 or |v| < 1e-4, and appending ".0" to integral values.
type Decimal struct {
	value float64
}

// NewDecimal constructs a Decimal from a finite float64, preserving its sign
// bit (including -0.0). It returns *Error with Kind ErrNonFiniteFloat for NaN
// or ±Inf.
func NewDecimal(v float64) (Decimal, error) {
	if math.IsNaN(v) || math.IsInf(v, 0) {
		return Decimal{}, newError(ErrNonFiniteFloat, "non-finite floating-point value")
	}
	return Decimal{value: v}, nil
}

// Float64 returns the underlying finite float64 value (preserving -0.0 if set).
func (d Decimal) Float64() float64 {
	return d.value
}

// Cmp compares d and other, normalizing -0.0 to 0.0 and returning -1 if
// d < other, 0 if d == other, or +1 if d > other.
func (d Decimal) Cmp(other Decimal) int {
	return cmp.Compare(d.value, other.value)
}

// IsZero reports whether d equals 0.0 (true for both +0.0 and -0.0).
func (d Decimal) IsZero() bool {
	return d.value == 0
}

// String formats d as a canonical Delin / RFC 8259 floating-point number
// (normalizing -0.0 to "0.0").
func (d Decimal) String() string {
	v := d.value
	if v == 0 {
		return "0.0"
	}
	abs := math.Abs(v)
	var mantissa, suffix string
	if abs >= 1e16 || abs < 1e-4 {
		var exp string
		mantissa, exp, _ = strings.Cut(strconv.FormatFloat(v, 'e', -1, 64), "e")
		exponent, _ := strconv.Atoi(exp)
		suffix = "e" + strconv.Itoa(exponent)
	} else {
		mantissa = strconv.FormatFloat(v, 'f', -1, 64)
		if math.Trunc(v) == v {
			return mantissa + ".0"
		}
	}

	// Rust rounds exact ties away from zero. Two shortest decimals can
	// round-trip to the same float without being equally close to it.
	orig := mantissa + suffix
	last := mantissa[len(mantissa)-1]
	if last%2 != 0 || !strings.Contains(mantissa, ".") {
		return orig
	}
	candidate := mantissa[:len(mantissa)-1] + string(last+1) + suffix
	if f, err := strconv.ParseFloat(candidate, 64); err != nil || f != v {
		return orig
	}
	a, _ := new(big.Rat).SetString(orig)
	b, _ := new(big.Rat).SetString(candidate)
	exact := new(big.Rat).SetFloat64(v)
	sum := new(big.Rat).Add(a, b)
	twice := new(big.Rat).Add(exact, exact)
	if twice.Cmp(sum) == 0 {
		return candidate
	}
	return orig
}

// MarshalJSON encodes d as a canonical RFC 8259 JSON floating-point token
// (normalizing -0.0 to "0.0").
func (d Decimal) MarshalJSON() ([]byte, error) {
	return []byte(d.String()), nil
}

// UnmarshalJSON decodes an RFC 8259 JSON number token into d.
func (d *Decimal) UnmarshalJSON(data []byte) error {
	l := newLexer(string(data))
	_, err := l.scanNumber(true)
	if err != nil || l.offset != len(data) {
		return invalidNumber()
	}
	v, ok := parseDecimal(l.src)
	if !ok {
		return numberOutOfRange()
	}
	*d = v
	return nil
}

func invalidNumber() *Error    { return newError(ErrInvalidNumber, "invalid number") }
func numberOutOfRange() *Error { return newError(ErrNumberOutOfRange, "number out of range") }

func (i Int128) negate() Int128 {
	lo, carry := bits.Add64(^i.lo, 1, 0)
	return Int128{hi: ^i.hi + int64(carry), lo: lo}
}

// digits is a validated, unsigned decimal integer without leading zeros.
func parseMagnitude(digits string, negative bool) (Int128, bool) {
	if len(digits) > 39 {
		return Int128{}, false
	}
	var hi, lo uint64
	for i := range len(digits) {
		carry, product := bits.Mul64(lo, 10)
		var overflow uint64
		lo, overflow = bits.Add64(product, uint64(digits[i]-'0'), 0)
		upper, product := bits.Mul64(hi, 10)
		hi, overflow = bits.Add64(product, carry, overflow)
		if upper != 0 || overflow != 0 {
			return Int128{}, false
		}
	}
	n := Int128{hi: int64(hi), lo: lo}
	if n.hi < 0 && !(negative && n == MinInt128()) {
		return Int128{}, false
	}
	if negative {
		n = n.negate()
	}
	return n, true
}

// Every float64 midpoint fits in 800 significant decimal digits.
const decimalDigits = 800

// The lexer has already validated the decimal syntax.
func parseDecimal(s string) (Decimal, bool) {
	significand, neg := strings.CutPrefix(s, "-")
	var exp int64
	if i := strings.IndexAny(significand, "eE"); i >= 0 {
		// ParseInt saturates to the signed limit on range errors.
		exp, _ = strconv.ParseInt(significand[i+1:], 10, 64)
		significand = significand[:i]
	}
	zero := Decimal{}
	if neg {
		zero.value = math.Copysign(0, -1)
	}
	first := strings.IndexAny(significand, "123456789")
	if first < 0 {
		return zero, true
	}
	dot := strings.IndexByte(significand, '.')
	if dot < 0 {
		dot = len(significand)
	}
	sigExp := int64(dot - first)
	if first < dot {
		sigExp--
	}
	// Compare before adding so even a saturated exponent cannot wrap.
	if exp > 309-sigExp {
		return Decimal{}, false
	}
	if exp < -325-sigExp {
		return zero, true
	}
	if len(significand) > decimalDigits || exp > 1000 || exp < -1000 {
		s = normalizedDecimal(significand[first:], neg, sigExp+exp)
	}
	f, err := strconv.ParseFloat(s, 64)
	if err != nil || math.IsInf(f, 0) {
		return Decimal{}, false
	}
	return Decimal{value: f}, true
}

// Keep the decimal point and exponent within strconv's limits. A sticky
// digit records whether the remaining tail moves us past a midpoint.
func normalizedDecimal(digits string, neg bool, exp int64) string {
	var b strings.Builder
	b.Grow(min(len(digits), decimalDigits) + 8)
	if neg {
		b.WriteByte('-')
	}
	n := 0
	for i := range len(digits) {
		if n == decimalDigits {
			if strings.IndexAny(digits[i:], "123456789") >= 0 {
				b.WriteByte('1')
			}
			break
		}
		if digits[i] == '.' {
			continue
		}
		if n == 1 {
			b.WriteByte('.')
		}
		b.WriteByte(digits[i])
		n++
	}
	b.WriteByte('e')
	b.WriteString(strconv.FormatInt(exp, 10))
	return b.String()
}
