package io.github.delinlang.delin;

import static io.github.delinlang.delin.DelinException.Kind.*;
import static org.junit.jupiter.api.Assertions.*;

import java.math.BigInteger;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import org.junit.jupiter.api.Test;

class DelinTest {
  @Test
  void sharedFixtures() throws Exception {
    Path suite = Paths.get("../conformance");
    try (DirectoryStream<Path> files = Files.newDirectoryStream(suite.resolve("valid"), "*.dln")) {
      for (Path file : files) {
        Path json = file.resolveSibling(file.getFileName().toString().replace(".dln", ".json"));
        Value value = Delin.parse(Files.readAllBytes(file));
        assertEquals(Delin.fromJson(Files.readAllBytes(json)), value, file.toString());
        String text = Delin.stringify(value);
        assertEquals(value, Delin.parse(text), file.toString());
        assertEquals(text, Delin.stringify(Delin.parse(text)));
        assertEquals(value, Delin.fromJson(Delin.toJsonPretty(value)));
        assertEquals(value, Delin.parse(Delin.toJson(value)));
      }
    }
    try (DirectoryStream<Path> files = Files.newDirectoryStream(suite.resolve("invalid"), "*.dln")) {
      for (Path file : files) {
        byte[] input = Files.readAllBytes(file);
        assertThrows(DelinException.class, () -> Delin.parse(input), file.toString());
      }
    }
  }

  @Test
  void strictJson() {
    for (String text : new String[]{"", "a: 1", "{a: 1}", "{\"a\":1\n\"b\":2}", "[1,]",
        "# hi\ntrue", "\\\\abc", "{\"a\".\"b\":2}", "{\"a\":0,\"a\":{}}"}) {
      assertThrows(DelinException.class, () -> Delin.fromJson(text), text);
    }
    assertEquals("{\n  \"\": [\n    true,\n    null\n  ]\n}",
        Delin.toJsonPretty(Delin.fromJson("\r{\t\"\": [true,\r\nnull] }")));
  }

  @Test
  void foldedPathsAndConflicts() {
    Value v = Delin.parse("true.a:1\ntrue.b:2\n\"true.a\":null");
    assertEquals(1, v.get("true").get("a").asInt());
    assertSame(Value.NULL, v.get("true.a"));
    assertNull(v.get("missing"));
    assertEquals("true: { a: 1, b: 2 }\n\"true.a\": null\n", Delin.stringify(v));
    DelinException e = failure("a.b:1\r\n\"a\".b:2", DuplicateKey);
    assertEquals(2, e.span().line);
    assertEquals(5, e.span().column);
    assertEquals(2, e.previous().start);
    assertEquals(3, e.previous().end);
    failure("a:1\na.b:2", PathConflict);
    failure("a.b:1\na:2", PathConflict);
    failure("a:{}\na.b:2", ReopenedExplicitObject);
    failure("a.b:2\na:{}", ReopenedExplicitObject);
    failure("a:1\rb:2", Syntax);
    failure("#bad\rcomment", ControlChar);
  }

  private DelinException failure(String text, DelinException.Kind kind) {
    DelinException e = assertThrows(DelinException.class, () -> Delin.parse(text));
    assertEquals(kind, e.kind(), text);
    return e;
  }

  @Test
  void unicodeAndBlocks() {
    assertEquals("😀", Delin.parse("\"\\uD83D\\uDE00\"").asString());
    assertEquals(6, failure("\"😀\": @", UnexpectedChar).span().column);
    failure("\"\\uD800\"", InvalidEscape);
    failure("\"\\uDC00\"", InvalidEscape);
    failure("\"\uD800\"", UnexpectedChar);
    failure("x:\r\\\\bad", InvalidBlockString);
    failure("\\\\bad\rtext", ControlChar);
    assertThrows(IllegalArgumentException.class, () -> Value.of("\uDC00"));
    assertEquals(InvalidUTF8, assertThrows(DelinException.class,
        () -> Delin.parse(new byte[]{'"', (byte) 0xff, '"'})).kind());
    String block = "x:\n  \\\\one\n  \\\\# two\n  \\\\\n";
    assertEquals(block, Delin.stringify(Delin.parse(block)));
    assertEquals("\"\\u0000\\n\"\n", Delin.stringify(Value.of("\0\n")));
  }

  @Test
  void numericLimitsAndSpelling() {
    BigInteger limit = BigInteger.ONE.shiftLeft(127);
    assertEquals(limit.negate(), Delin.parse("-" + limit).asInteger());
    assertThrows(ArithmeticException.class, () -> Delin.parse("-" + limit).asLong());
    failure(limit.toString(), NumberOutOfRange);
    failure(limit.negate().subtract(BigInteger.ONE).toString(), NumberOutOfRange);
    failure("1e309", NumberOutOfRange);
    for (String s : new String[]{"+1", ".1", "01", "1.", "1e+", "-.2", "1f"}) failure(s, InvalidNumber);
    assertThrows(IllegalArgumentException.class, () -> Value.of(Double.NaN));
    assertNotEquals(Value.of(1), Value.of(1.0));
    assertEquals("[0.0,5e-324,1.7976931348623157e308,10000000.0,1e16,0.0001,1e-5]",
        Delin.toJson(Delin.parse("[-0.0,5e-324,1.7976931348623157e308,1e7,1e16,1e-4,1e-5]")));
  }

  @Test
  void depthAndImmutability() {
    Map<String, Value> entries = new LinkedHashMap<>();
    entries.put("z", Value.of(1));
    entries.put("a", Value.of(2));
    Value object = Value.object(entries);
    entries.clear();
    assertEquals("{\"z\":1,\"a\":2}", Delin.toJson(object));
    assertThrows(UnsupportedOperationException.class, () -> object.asObject().clear());
    String path = String.join(".", Collections.nCopies(128, "a"));
    Value max = Delin.parse(path + ":0");
    assertThrows(IllegalArgumentException.class, () -> Value.array(Collections.singletonList(max)));
    failure(path + ":[]", DepthLimitExceeded);
    failure(path + ".b:1", DepthLimitExceeded);
  }
}
