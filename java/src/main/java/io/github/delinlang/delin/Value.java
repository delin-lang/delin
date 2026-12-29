package io.github.delinlang.delin;

import java.math.BigInteger;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/** An immutable Delin value. Object iteration follows insertion order. */
public final class Value {
  public enum Kind { NULL, BOOLEAN, INTEGER, FLOAT, STRING, ARRAY, OBJECT }

  public static final Value NULL = new Value(Kind.NULL, null, 0);
  private static final Value TRUE = new Value(Kind.BOOLEAN, true, 0);
  private static final Value FALSE = new Value(Kind.BOOLEAN, false, 0);

  private final Kind kind;
  private final Object data;
  private final int depth;

  private Value(Kind kind, Object data, int depth) {
    if (depth > Delin.MAX_DEPTH) throw new IllegalArgumentException("maximum depth exceeded");
    this.kind = kind;
    this.data = data;
    this.depth = depth;
  }

  public static Value of(boolean value) {
    return value ? TRUE : FALSE;
  }

  public static Value of(long value) {
    return of(BigInteger.valueOf(value));
  }

  public static Value of(BigInteger value) {
    if (value.bitLength() > 127) throw new IllegalArgumentException("integer outside signed 128-bit range");
    return new Value(Kind.INTEGER, value, 0);
  }

  public static Value of(double value) {
    if (!Double.isFinite(value)) throw new IllegalArgumentException("non-finite float");
    return new Value(Kind.FLOAT, value == 0 ? 0.0 : value, 0);
  }

  public static Value of(String value) {
    checkString(value);
    return new Value(Kind.STRING, value, 0);
  }

  private static void checkString(String text) {
    for (int i = 0; i < text.length();) {
      int cp = text.codePointAt(i);
      if (cp >= 0xd800 && cp <= 0xdfff) throw new IllegalArgumentException("unpaired surrogate");
      i += Character.charCount(cp);
    }
  }

  public static Value array(List<Value> elements) {
    List<Value> copy = new ArrayList<>(elements);
    int depth = 1;
    for (Value child : copy) depth = Math.max(depth, child.depth + 1);
    return new Value(Kind.ARRAY, Collections.unmodifiableList(copy), depth);
  }

  public static Value object(Map<String, Value> entries) {
    Map<String, Value> copy = new LinkedHashMap<>();
    int depth = 1;
    for (Map.Entry<String, Value> entry : entries.entrySet()) {
      checkString(entry.getKey());
      depth = Math.max(depth, entry.getValue().depth + 1);
      if (copy.put(entry.getKey(), entry.getValue()) != null) {
        throw new IllegalArgumentException("duplicate key");
      }
    }
    return new Value(Kind.OBJECT, Collections.unmodifiableMap(copy), depth);
  }

  public Kind kind() {
    return kind;
  }

  private Object require(Kind expected) {
    if (kind != expected) throw new IllegalStateException("expected " + expected + ", got " + kind);
    return data;
  }

  public boolean asBoolean() {
    return (Boolean) require(Kind.BOOLEAN);
  }

  public String asString() {
    return (String) require(Kind.STRING);
  }

  public BigInteger asInteger() {
    return (BigInteger) require(Kind.INTEGER);
  }

  public int asInt() {
    return asInteger().intValueExact();
  }

  public long asLong() {
    return asInteger().longValueExact();
  }

  public double asDouble() {
    return (Double) require(Kind.FLOAT);
  }

  @SuppressWarnings("unchecked")
  public List<Value> asArray() {
    return (List<Value>) require(Kind.ARRAY);
  }

  @SuppressWarnings("unchecked")
  public Map<String, Value> asObject() {
    return (Map<String, Value>) require(Kind.OBJECT);
  }

  /** Returns null for a missing key and Value.NULL for an explicit null. */
  public Value get(String key) {
    return asObject().get(key);
  }

  @Override
  public boolean equals(Object other) {
    if (!(other instanceof Value)) return false;
    Value that = (Value) other;
    return kind == that.kind && Objects.equals(data, that.data);
  }

  @Override
  public int hashCode() {
    return Objects.hash(kind, data);
  }

  @Override
  public String toString() {
    return Delin.toJson(this);
  }
}
