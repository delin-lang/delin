package io.github.delinlang.delin;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

/** Test-only adapter for the repository's conformance runner. */
public final class ConformanceMain {
  public static void main(String[] args) throws IOException {
    ByteArrayOutputStream input = new ByteArrayOutputStream();
    byte[] buffer = new byte[8192];
    int count;
    while ((count = System.in.read(buffer)) != -1) input.write(buffer, 0, count);
    try {
      String output;
      switch (args[0]) {
        case "to-json": output = Delin.toJson(Delin.parse(input.toByteArray())); break;
        case "from-json": output = Delin.stringify(Delin.fromJson(input.toByteArray())); break;
        default: throw new IllegalArgumentException(args[0]);
      }
      System.out.write(output.getBytes(StandardCharsets.UTF_8));
      System.out.flush();
    } catch (DelinException e) {
      System.err.println(e.getMessage());
      System.exit(1);
    }
  }
}
