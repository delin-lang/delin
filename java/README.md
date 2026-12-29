# Delin for Java

The Java 8+ library implements the [Delin 0.1.0 specification](../spec/delin.abnf) with no runtime dependencies. Build it from this repository with Maven and a JDK.

## Read and write data

```java
import io.github.delinlang.delin.Delin;
import io.github.delinlang.delin.Value;

Value config = Delin.parse("server.port:8080 # local\nserver.tls:false\n");
int port = config.get("server").get("port").asInt();
String text = Delin.stringify(config);
// server: { port: 8080, tls: false }
String json = Delin.toJson(config);
// {"server":{"port":8080,"tls":false}}
Value restored = Delin.fromJson(json);
```

Both parsers accept a Java string or strict UTF-8 bytes. Use `Delin.toJsonPretty(value)` for two-space indentation. Use [`delin fmt`](../rust/delin-cli) to preserve comments, folded paths and root braces. The Java library renders semantic values and omits outer braces for nonempty root objects.

Values are immutable. Use `Value.of` for strings, booleans, integers and doubles, `Value.array` for lists and `Value.object` for maps. Object iteration follows input order. A missing key returns Java `null`, while an explicit null is `Value.NULL`.

Integers use `BigInteger` within the signed 128-bit range. Use `asInteger()` for full precision or `asInt()` and `asLong()` for checked conversions. Floating-point tokens use finite `double` values and remain distinct from integers. Both signs of floating-point zero render as `0.0`.

Parse failures throw `DelinException`. Inspect `kind()`, `span()` and the optional `previous()` definition for conflicts. Spans use half-open UTF-16 offsets, one-based lines and one-based Unicode scalar columns. The 128-level depth limit includes implicit root objects and folded path prefixes.

## Verify from the repository root

```sh
mvn -f java/pom.xml clean verify
CLASSPATH=java/target/classes:java/target/test-classes node conformance/runner.mjs \
  --decoder "java io.github.delinlang.delin.ConformanceMain to-json" \
  --from-json "java io.github.delinlang.delin.ConformanceMain from-json"
```

On Windows, separate the two classpath entries with `;`. The adapter and JUnit are test-only.
