package io.github.delinlang.delin;

import static io.github.delinlang.delin.Value.Kind.*;

import java.math.BigDecimal;
import java.math.MathContext;
import java.math.RoundingMode;
import java.util.List;
import java.util.Map;

final class Renderer {
  private static final int INLINE_WIDTH = 80;
  private final StringBuilder out = new StringBuilder();

  static String quote(String text) {
    StringBuilder quoted = new StringBuilder("\"");
    for (int i = 0; i < text.length(); i++) {
      char c = text.charAt(i);
      int escape = "\"\\\b\f\n\r\t".indexOf(c);
      if (escape >= 0) quoted.append('\\').append("\"\\bfnrt".charAt(escape));
      else if (c < 32) {
        quoted.append("\\u00").append(Character.forDigit(c >> 4, 16)).append(Character.forDigit(c & 15, 16));
      } else quoted.append(c);
    }
    return quoted.append('"').toString();
  }

  // Double.toString differs across JDKs. Find the shortest decimal that rounds
  // back to this binary value, breaking decimal ties away from zero.
  private static String decimal(double number) {
    if (number == 0) return "0.0";
    BigDecimal exact = new BigDecimal(number);
    BigDecimal candidate = exact;
    for (int precision = 1; precision <= 17; precision++) {
      candidate = exact.round(new MathContext(precision, RoundingMode.HALF_UP));
      if (candidate.doubleValue() == number) break;
      // At powers of two the interval is wider away from zero.
      if (Math.abs(number) == Math.scalb(1.0, Math.getExponent(number))) {
        candidate = exact.round(new MathContext(precision, RoundingMode.UP));
        if (candidate.doubleValue() == number) break;
      }
    }
    candidate = candidate.stripTrailingZeros();
    int exponent = candidate.precision() - candidate.scale() - 1;
    if (exponent < -4 || exponent >= 16) {
      return candidate.scaleByPowerOfTen(-exponent).toPlainString() + "e" + exponent;
    }
    return candidate.toPlainString() + (candidate.scale() <= 0 ? ".0" : "");
  }

  private static String scalar(Value value) {
    switch (value.kind()) {
      case NULL: return "null";
      case BOOLEAN: return Boolean.toString(value.asBoolean());
      case STRING: return quote(value.asString());
      case INTEGER: return value.asInteger().toString();
      case FLOAT: return decimal(value.asDouble());
      default: throw new IllegalArgumentException("expected scalar");
    }
  }

  String json(Value value, boolean pretty) {
    writeJson(value, pretty, "");
    return out.toString();
  }

  private void writeJson(Value value, boolean pretty, String indent) {
    boolean object = value.kind() == OBJECT;
    if (!object && value.kind() != ARRAY) {
      out.append(scalar(value));
      return;
    }
    out.append(object ? '{' : '[');
    String inner = pretty ? indent + "  " : "";
    int count = 0;
    if (object) {
      for (Map.Entry<String, Value> entry : value.asObject().entrySet()) {
        if (count++ > 0) out.append(',');
        if (pretty) out.append('\n').append(inner);
        out.append(quote(entry.getKey())).append(pretty ? ": " : ":");
        writeJson(entry.getValue(), pretty, inner);
      }
    } else {
      for (Value child : value.asArray()) {
        if (count++ > 0) out.append(',');
        if (pretty) out.append('\n').append(inner);
        writeJson(child, pretty, inner);
      }
    }
    if (pretty && count > 0) out.append('\n').append(indent);
    out.append(object ? '}' : ']');
  }

  String delin(Value value) {
    if (value.kind() == OBJECT && !value.asObject().isEmpty()) entries(value, "");
    else {
      write(value, "", 0);
      out.append('\n');
    }
    return out.toString();
  }

  private static String key(String name) {
    if (name.isEmpty() || !Lexer.first(name.charAt(0))) return quote(name);
    for (int i = 1; i < name.length(); i++) if (!Lexer.part(name.charAt(i))) return quote(name);
    return name;
  }

  private static boolean block(Value value) {
    if (value.kind() != STRING || value.asString().indexOf('\n') < 0) return false;
    String text = value.asString();
    for (int i = 0; i < text.length(); i++) {
      char c = text.charAt(i);
      if (c == 127 || c < 32 && c != '\n' && c != '\t') return false;
    }
    return true;
  }

  private void writeBlock(Value value, String indent) {
    String prefix = indent + "\\\\";
    out.append(prefix).append(value.asString().replace("\n", "\n" + prefix));
  }

  private static int width(String s) {
    return s.codePointCount(0, s.length());
  }

  // Objects may inline one more object level. Arrays only inline leaves.
  private static String inline(Value value, int prefix, int objectLevels) {
    boolean object = value.kind() == OBJECT;
    if (!object && value.kind() != ARRAY) return block(value) ? null : scalar(value);
    if (object && value.asObject().isEmpty()) return "{}";
    if (!object && value.asArray().isEmpty()) return "[]";
    if (objectLevels < 0 || object && objectLevels == 0) return null;
    StringBuilder line = new StringBuilder(object ? "{ " : "[");
    int count = 0;
    if (object) {
      for (Map.Entry<String, Value> entry : value.asObject().entrySet()) {
        String child = inline(entry.getValue(), 0, objectLevels - 1);
        if (child == null) return null;
        if (count++ > 0) line.append(", ");
        line.append(key(entry.getKey())).append(": ").append(child);
      }
    } else {
      for (Value element : value.asArray()) {
        String child = inline(element, 0, -1);
        if (child == null) return null;
        if (count++ > 0) line.append(", ");
        line.append(child);
      }
    }
    String text = line.append(object ? " }" : "]").toString();
    return prefix + width(text) <= INLINE_WIDTH ? text : null;
  }

  private void entries(Value value, String indent) {
    for (Map.Entry<String, Value> entry : value.asObject().entrySet()) {
      String label = indent + key(entry.getKey()) + ":";
      out.append(label);
      if (block(entry.getValue())) {
        out.append('\n');
        writeBlock(entry.getValue(), indent + "  ");
      } else {
        out.append(' ');
        write(entry.getValue(), indent, width(label) + 1);
      }
      out.append('\n');
    }
  }

  private void write(Value value, String indent, int prefix) {
    String line = inline(value, prefix, 2);
    if (line != null) out.append(line);
    else if (value.kind() == OBJECT) {
      out.append("{\n");
      entries(value, indent + "  ");
      out.append(indent).append('}');
    } else if (value.kind() == ARRAY) array(value.asArray(), indent);
    else writeBlock(value, indent);
  }

  private void array(List<Value> values, String indent) {
    String inner = indent + "  ";
    boolean hug = true;
    for (Value child : values) {
      if (child.kind() != OBJECT || inline(child, inner.length(), 2) != null) {
        hug = false;
        break;
      }
    }
    out.append(hug ? "[" : "[\n");
    for (int i = 0; i < values.size(); i++) {
      Value child = values.get(i);
      if (hug) {
        if (i > 0) out.append(", ");
        out.append("{\n");
        entries(child, inner);
        out.append(indent).append('}');
      } else if (block(child)) {
        writeBlock(child, inner);
        if (i + 1 < values.size()) out.append('\n').append(inner).append(',');
        out.append('\n');
      } else {
        out.append(inner);
        write(child, inner, inner.length());
        out.append(",\n");
      }
    }
    if (!hug) out.append(indent);
    out.append(']');
  }
}
