package io.github.delinlang.delin;

import java.nio.ByteBuffer;
import java.nio.CharBuffer;
import java.nio.charset.CoderResult;
import java.nio.charset.StandardCharsets;

/** Parsing and rendering of Delin and strict JSON semantic values. */
public final class Delin {
  public static final int MAX_DEPTH = 128;

  private Delin() {}

  public static Value parse(String source) {
    return new Parser(source, false).parse();
  }

  public static Value parse(byte[] utf8) {
    return parse(decode(utf8));
  }

  public static Value fromJson(String source) {
    return new Parser(source, true).parse();
  }

  public static Value fromJson(byte[] utf8) {
    return fromJson(decode(utf8));
  }

  private static String decode(byte[] utf8) {
    ByteBuffer bytes = ByteBuffer.wrap(utf8);
    CharBuffer chars = CharBuffer.allocate(utf8.length);
    CoderResult result = StandardCharsets.UTF_8.newDecoder().decode(bytes, chars, true);
    chars.flip();
    if (result.isError()) {
      throw new DelinException(DelinException.Kind.InvalidUTF8,
          "invalid UTF-8 at byte " + bytes.position(), chars.toString(), chars.limit(), chars.limit(), null);
    }
    return chars.toString();
  }

  /** Renders semantic data with a final LF and an implicit nonempty root object. */
  public static String stringify(Value value) {
    return new Renderer().delin(value);
  }

  public static String toJson(Value value) {
    return new Renderer().json(value, false);
  }

  public static String toJsonPretty(Value value) {
    return new Renderer().json(value, true);
  }
}
