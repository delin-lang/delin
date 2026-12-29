package io.github.delinlang.delin;

/** A syntax or semantic error with an optional earlier conflicting definition. */
public final class DelinException extends IllegalArgumentException {
  private static final long serialVersionUID = 1L;

  public enum Kind {
    Syntax, UnexpectedEof, UnexpectedChar, ControlChar, InvalidEscape, UnterminatedString,
    InvalidBlockString, InvalidNumber, NumberOutOfRange, DepthLimitExceeded,
    DuplicateKey, PathConflict, ReopenedExplicitObject, InvalidUTF8
  }

  /** Half-open UTF-16 offsets and one-based line and Unicode scalar column. */
  public static final class Span implements java.io.Serializable {
    private static final long serialVersionUID = 1L;
    public final int start, end, line, column;

    Span(String source, int start, int end) {
      this.start = start;
      this.end = end;
      int lines = 1;
      for (int i = 0; i < start; i++) if (source.charAt(i) == '\n') lines++;
      line = lines;
      column = source.codePointCount(source.lastIndexOf('\n', start - 1) + 1, start) + 1;
    }
  }

  private final Kind kind;
  private final Span span;
  private final Span previous;

  DelinException(Kind kind, String message, String source, int start, int end, Span previous) {
    this(kind, message, source, new Span(source, start, end), previous);
  }

  private DelinException(Kind kind, String message, String source, Span span, Span previous) {
    super(message + " at " + span.line + ":" + span.column + snippet(source, span));
    this.kind = kind;
    this.span = span;
    this.previous = previous;
  }

  private static String snippet(String source, Span span) {
    int left = source.lastIndexOf('\n', span.start - 1) + 1;
    int right = source.indexOf('\n', span.start);
    if (right < 0) right = source.length();
    StringBuilder out = new StringBuilder("\n").append(source.substring(left, right).replace('\r', ' ')).append('\n');
    for (int i = left; i < span.start; i += Character.charCount(source.codePointAt(i))) {
      out.append(source.charAt(i) == '\t' ? '\t' : ' ');
    }
    return out.append('^').toString();
  }

  public Kind kind() {
    return kind;
  }

  public Span span() {
    return span;
  }

  public Span previous() {
    return previous;
  }
}
