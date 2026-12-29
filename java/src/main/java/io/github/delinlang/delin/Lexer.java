package io.github.delinlang.delin;

import static io.github.delinlang.delin.DelinException.Kind.*;

import java.math.BigInteger;

/** Single-token scanner. Only LF and CRLF advance the line number. */
final class Lexer {
  static final class Token {
    final String kind;
    final int start, end, line;
    final Value value;

    Token(String kind, int start, int end, int line, Value value) {
      this.kind = kind;
      this.start = start;
      this.end = end;
      this.line = line;
      this.value = value;
    }

    boolean is(String expected) {
      return kind.equals(expected);
    }
  }

  final String source;
  final boolean json;
  int line = 1;
  private int pos;

  Lexer(String source, boolean json) {
    this.source = source;
    this.json = json;
  }

  private DelinException error(DelinException.Kind kind, String message, int start) {
    return new DelinException(kind, message, source, start, pos, null);
  }

  static boolean first(char c) {
    return c == '_' || c == '$' || c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z';
  }

  static boolean part(char c) {
    return first(c) || digit(c) || c == '-';
  }

  private static boolean digit(char c) {
    return c >= '0' && c <= '9';
  }

  private char peek() {
    return pos == source.length() ? 0 : source.charAt(pos);
  }

  private boolean consume(char c) {
    if (peek() != c) return false;
    pos++;
    return true;
  }

  Token next() {
    int lastContent = pos == 0 ? 0 : line;
    while (pos < source.length()) {
      if (consume('\n')) line++;
      else if (!json && consume('#')) {
        lastContent = line;
        lineText();
      } else if (!consume(' ') && !consume('\t') && !consume('\r')) break;
    }
    if (pos == source.length()) return new Token("eof", pos, pos, line, null);
    int start = pos;
    int startLine = line;
    char c = source.charAt(pos++);
    if ("{}[]:,".indexOf(c) >= 0 || !json && c == '.' && !digit(peek())) {
      return new Token(String.valueOf(c), start, pos, line, null);
    }
    if (first(c)) {
      while (part(peek())) pos++;
      return new Token("bare", start, pos, line, Value.of(source.substring(start, pos)));
    }
    if (c == '"') {
      Value value = Value.of(quoted(start));
      return new Token("quoted", start, pos, line, value);
    }
    if (!json && c == '\\' && consume('\\')) {
      if (line == lastContent) {
        throw error(InvalidBlockString, "block string must start on its own line", start);
      }
      Value value = Value.of(block());
      return new Token("block", start, pos, startLine, value);
    }
    if (digit(c) || c == '-') {
      Value number = number(start, c);
      return new Token("number", start, pos, line, number);
    }
    if (c == '+' || c == '.') throw error(InvalidNumber, "invalid number", start);
    throw error(UnexpectedChar, "unexpected character", start);
  }

  private void digits(int start) {
    if (!digit(peek())) throw error(InvalidNumber, "expected a digit", start);
    while (digit(peek())) pos++;
  }

  private Value number(int start, char first) {
    if (first == '-') {
      if (!digit(peek())) throw error(InvalidNumber, "expected a digit", start);
      first = source.charAt(pos++);
    }
    if (first != '0') while (digit(peek())) pos++;
    boolean fraction = consume('.');
    if (fraction) digits(start);
    boolean exponent = consume('e') || consume('E');
    if (exponent) {
      if (!consume('+')) consume('-');
      digits(start);
    }
    if (part(peek()) || peek() == '.' || peek() == '+') {
      throw error(InvalidNumber, "invalid number", start);
    }
    if (fraction || exponent) {
      double value = Double.parseDouble(source.substring(start, pos));
      if (Double.isFinite(value)) return Value.of(value);
    } else if (pos - start <= 40) {
      BigInteger value = new BigInteger(source.substring(start, pos));
      if (value.bitLength() <= 127) return Value.of(value);
    }
    throw error(NumberOutOfRange, "number out of range", start);
  }

  private void scalar() {
    int cp = source.codePointAt(pos);
    if (cp >= 0xd800 && cp <= 0xdfff) throw error(UnexpectedChar, "unpaired surrogate", pos);
    pos += Character.charCount(cp);
  }

  private String lineText() {
    int start = pos;
    while (pos < source.length() && peek() != '\n' && !source.startsWith("\r\n", pos)) {
      if (peek() == 127 || peek() < 32 && peek() != '\t') {
        throw error(ControlChar, "control character in line", pos);
      }
      scalar();
    }
    return source.substring(start, pos);
  }

  private String block() {
    StringBuilder text = new StringBuilder(lineText());
    while (pos < source.length()) {
      int next = pos + (peek() == '\r' ? 2 : 1);
      while (next < source.length() && " \t\r".indexOf(source.charAt(next)) >= 0) next++;
      if (!source.startsWith("\\\\", next)) break;
      line++;
      pos = next + 2;
      text.append('\n').append(lineText());
    }
    return text.toString();
  }

  private String quoted(int start) {
    StringBuilder text = new StringBuilder();
    while (pos < source.length()) {
      if (consume('"')) return text.toString();
      if (consume('\\')) {
        if (pos == source.length()) break;
        escape(text, pos - 1);
      } else {
        if (peek() < 32) throw error(ControlChar, "control character in string", pos);
        int begin = pos;
        scalar();
        text.append(source, begin, pos);
      }
    }
    throw error(UnterminatedString, "unterminated string", start);
  }

  private void escape(StringBuilder text, int start) {
    char c = source.charAt(pos++);
    int index = "\"\\/bfnrt".indexOf(c);
    if (index >= 0) {
      text.append("\"\\/\b\f\n\r\t".charAt(index));
      return;
    }
    if (c != 'u') throw error(InvalidEscape, "invalid escape", start);
    char high = hex(start);
    if (Character.isLowSurrogate(high)) throw error(InvalidEscape, "unpaired low surrogate", start);
    text.append(high);
    if (Character.isHighSurrogate(high)) {
      if (!consume('\\') || !consume('u')) throw error(InvalidEscape, "expected low surrogate", start);
      char low = hex(pos - 2);
      if (!Character.isLowSurrogate(low)) throw error(InvalidEscape, "expected low surrogate", start);
      text.append(low);
    }
  }

  private char hex(int start) {
    int code = 0;
    for (int i = 0; i < 4; i++) {
      int digit = Character.digit(peek(), 16);
      if (peek() > 127 || digit < 0) throw error(InvalidEscape, "invalid Unicode escape", start);
      code = code * 16 + digit;
      pos++;
    }
    return (char) code;
  }
}
