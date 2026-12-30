import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import {
  Decimal, DelinError, MAX_DEPTH, fromJson, parse, stringify, toJson, toJsonPretty,
} from "@delin-lang/delin";
import { tokenizeDelin } from "@delin-lang/delin/highlight";

const lossless = { intMode: "bigint", floatMode: "decimal", objectMode: "map" };
const suite = new URL("../../conformance/", import.meta.url);
const read = file => readFileSync(new URL(file, suite), "utf8");

if (existsSync(suite)) {
  for (const group of ["valid", "invalid"]) {
    for (const name of readdirSync(new URL(group + "/", suite)).sort()) {
      if (!name.endsWith(".dln")) continue;
      const base = group + "/" + name.slice(0, -4);
      test(base, () => {
        const source = read(base + ".dln");
        if (group === "invalid") {
          assert.throws(() => parse(source, lossless), DelinError);
          return;
        }
        const value = parse(source, lossless);
        const compact = stringify(value, { compact: true });
        assert.equal(toJson(parse(compact, lossless)), toJson(value));
        assert.doesNotMatch(compact, /[\r\n]/);
        assert.ok(Buffer.byteLength(compact) <= Buffer.byteLength(toJson(value)));
        const json = read(base + ".json");
        assert.equal(toJsonPretty(value) + "\n", json);
        assert.equal(toJson(fromJson(json, lossless)), toJson(value));
        assert.equal(toJson(parse(stringify(value), lossless)), toJson(value));
      });
    }
  }
} else if (process.env.CI) {
  throw new Error(`Missing conformance suite at ${suite}`);
}

test("only a colon confirms a Delin key path", () => {
  const path = 'app.$id."a\\tb"';
  const source = path + ": [true,false,null,-2,1.5e+2]\n" + path;
  const tokens = tokenizeDelin(source);
  assert.equal(tokens.map(t => t.text).join(""), source);
  assert.deepEqual(tokens.map(t => t.kind), [
    "key", "dot", "meta", "dot", "quoted", "escape", "quoted", "punct", null,
    "punct", "boolean", "punct", "boolean", "punct", "null", "punct", "integer",
    "punct", "float", "punct", null,
    null, null, null, null, "string", "escape", "string",
  ]);
});

test("Delin highlighting preserves raw lines, comments and malformed escapes", () => {
  const source = '\t\\\\東京 # raw\r\n"\\u0041\\q" # note\rx:\r\\\\bad';
  const tokens = tokenizeDelin(source);
  assert.equal(tokens.map(t => t.text).join(""), source);
  assert.deepEqual(tokens.map(t => [t.text, t.kind]), [
    ["\t", null], ["\\\\", "prefix"], ["東京 # raw", "raw"], ["\r\n", null],
    ['"', "string"], ["\\u0041", "escape"], ["\\q", "illegal"], ['"', "string"],
    [" ", null], ["# note", "comment"], ["\r", null],
    ["x", "key"], [":", "punct"], ["\r", null], ["\\\\bad", "illegal"],
  ]);
  assert.deepEqual(tokenizeDelin("\\\\one\r\\\\two").at(-1), { text: "\\\\two", kind: "illegal" });
});

test("integer modes preserve safe boundaries and signed 128-bit limits", () => {
  const min = -(1n << 127n);
  const max = -min - 1n;
  const input = `[-0,9007199254740991,-9007199254740992,${min},${max}]`;
  assert.deepEqual(parse(input), [0, Number.MAX_SAFE_INTEGER, -9007199254740992n, min, max]);
  assert.deepEqual(parse(input, { intMode: "bigint" }), [0n, 9007199254740991n, -9007199254740992n, min, max]);
  assert.equal(parse(String(max), { intMode: "number" }), Number(max));
  for (const invalid of [min - 1n, max + 1n, "1e500"]) {
    for (const decode of [parse, fromJson]) {
      assert.throws(() => decode(String(invalid)), { kind: "NumberOutOfRange" });
    }
  }
  assert.throws(() => stringify(max + 1n), RangeError);
});

test("both parsers validate modes and preserve decimal identity on request", () => {
  for (const decode of [parse, fromJson]) {
    assert.deepEqual(decode("[1,1.0,2.5e-3]"), [1, 1, 0.0025]);
    assert.equal(decode("1.0", { floatMode: "number" }), 1);
    assert.deepEqual(decode("[1,1.0,2.5e-3]", { floatMode: "decimal" }), [1, new Decimal(1), new Decimal(0.0025)]);
    for (const options of [{ intMode: "float" }, { floatMode: null }, { objectMode: "plain" }]) {
      assert.throws(() => decode("0", options), TypeError);
    }
  }
});

test("decimal output preserves float identity across exponent thresholds", () => {
  const value = fromJson("[100,1e2,-0.0,1e-4,1e-5,1e15,1e16,1e20,5e-324]", lossless);
  assert.equal(toJson(value), "[100,100.0,0.0,0.0001,1e-5,1000000000000000.0,1e16,1e20,5e-324]");
  assert.equal(toJson(parse("[1000000000000000.25,1290.0e-1]", lossless)), "[1000000000000000.3,129.0]");
  assert.equal(stringify(129 / 2 ** 21), "6.151199340820313e-5\n");
  assert.equal(parse("2.5e-3"), 0.0025);
  assert.equal(stringify([100, 100n, new Decimal(100), 0.125]), "[100, 100, 100.0, 0.125]\n");
  for (const v of [NaN, Infinity, -Infinity]) assert.throws(() => new Decimal(v), RangeError);
});

test("folded prefixes retain first-seen order and have independent scopes", () => {
  const source = 'p.z: 1, "200": 2, p."200": 3, "p.z": {}, other: { p.z: null }';
  const map = parse(source, { objectMode: "map", intMode: "bigint" });
  assert.deepEqual([...map.keys()], ["p", "200", "p.z", "other"]);
  assert.deepEqual([...map.get("p")], [["z", 1n], ["200", 3n]]);
  assert.equal(toJson(map), '{"p":{"z":1,"200":3},"200":2,"p.z":{},"other":{"p":{"z":null}}}');
  assert.equal(toJson(parse(stringify(map), lossless)), toJson(map));
  assert.equal(stringify(fromJson('{"z":1,"200":2,"a.b":3}', lossless)), 'z: 1\n"200": 2\n"a.b": 3\n');
  const obj = parse("__proto__.constructor: 42");
  assert.equal(Object.getPrototypeOf(obj), null);
  assert.equal(Object.getPrototypeOf(obj.__proto__), null);
  assert.equal(obj.__proto__.constructor, 42);
});

test("conflicts identify the offending segment and previous definition", () => {
  const source = '"😀".key: 1\r\n"😀".key: 2';
  assert.throws(() => parse(source), error => {
    assert.ok(error instanceof SyntaxError && error instanceof DelinError);
    assert.equal(error.kind, "DuplicateKey");
    assert.equal(error.reason, 'duplicate key "key"');
    assert.equal(error.line, 2);
    assert.equal(error.column, 5);
    assert.equal(error.offset, source.lastIndexOf("key"));
    assert.equal(error.endOffset, source.lastIndexOf("key") + 3);
    assert.deepEqual(error.previous, { line: 1, column: 5, offset: 5, endOffset: 8 });
    assert.equal(error.message, 'duplicate key "key" at 2:5\n2 | "😀".key: 2\n  |     ^^^\n'
      + 'note: previous definition here at 1:5\n1 | "😀".key: 1\n  |     ^^^');
    return true;
  });
  for (const src of ["a.b: 1, a: {}", "a: {}, a.b: 1"]) {
    assert.throws(() => parse(src), { kind: "ReopenedExplicitObject" });
  }
  for (const src of ["a.b: 1, a: []", "a: 1, a: {}", "a: [], a.b: false"]) {
    assert.throws(() => parse(src), { kind: "PathConflict" });
  }
});

test("non-conflict errors expose UTF-16 spans and an empty span at EOF", () => {
  for (const [source, reason, offset, endOffset] of [
    ["a: 😀", "unexpected character '😀'", 3, 5],
    ['"\\😀"', 'invalid escape sequence: \\😀', 1, 4],
    ['"\\u12😀"', 'invalid escape sequence: \\u12😀', 1, 7],
    ["a:", "unexpected end of input", 2, 2],
  ]) {
    assert.throws(() => parse(source), error => {
      assert.ok(error instanceof DelinError);
      assert.equal(error.previous, undefined);
      assert.equal(error.reason, reason);
      assert.equal(error.offset, offset);
      assert.equal(error.endOffset, endOffset);
      return true;
    });
  }
});

test("standalone CR counts as horizontal whitespace outside line text", () => {
  for (const decode of [parse, fromJson]) {
    assert.equal(toJson(decode('{"a":1,\r"b":2}')), '{"a":1,"b":2}');
    assert.throws(() => decode('{\r\n"a":1,\r"a":2}'), {
      kind: "DuplicateKey", line: 2, column: 8, offset: 10,
      message: 'duplicate key "a" at 2:8\n2 | "a":1, "a":2}\n  |        ^^^\n'
        + 'note: previous definition here at 2:1\n2 | "a":1, "a":2}\n  | ^^^',
    });
  }
  for (const source of ["a: 1 # note\rb: 2", "\\\\one\r\\\\two"]) {
    const offset = source.indexOf("\r");
    assert.throws(() => parse(source), {
      kind: "ControlChar", reason: "unescaped control character U+000D",
      line: 1, column: offset + 1, offset, endOffset: offset + 1,
    });
  }
  assert.equal(parse("\\\\one\r\n\r\\\\two"), "one\ntwo");
});

test("strict JSON rejects Delin extensions and decoded duplicate keys", () => {
  for (const src of ["", "# comment", "true: 1", "{a:1}", '{"a".b:1}', '{"a":1\r\n"b":2}',
    "[1,]", '{"a":1,}', "\\\\raw", "false # note"]) {
    parse(src);
    assert.throws(() => fromJson(src), DelinError, src);
  }
  assert.throws(() => fromJson('{"a":0,"\\u0061":{}}'), { kind: "DuplicateKey" });
  assert.equal(stringify(fromJson('{\r\n""\r:\t"\\uD83D\\uDE00"\n}', lossless)), '"": "😀"\n');
  assert.equal(stringify(fromJson("{}")), "{}\n");
});

test("both grammars enforce number syntax and Unicode scalar strings", () => {
  for (const src of ["+1", ".5", "1.", "1e-", "-01", "1_0", "NaN", "Infinity",
    '"\\uDC00"', '"\\uD800\\u0041"', '"\ud800"', '"\\uD800\udc00"', '"a\tb"', '"\\x20"', "\ufeff1"]) {
    for (const decode of [parse, fromJson]) assert.throws(() => decode(src), DelinError, src);
  }
  assert.throws(() => parse('"\\😀"'), error =>
    error instanceof DelinError && error.message.isWellFormed() && error.message.includes("😀"));
  assert.throws(() => parse("# \x7f"), { kind: "ControlChar" });
  assert.throws(() => parse("\\\\\ud800"), DelinError);
  assert.throws(() => parse("# \ud800"), { kind: "UnexpectedChar" });
  assert.throws(() => parse("x: \\\\raw"), { kind: "InvalidBlockString" });
});

test("depth includes implicit roots and every folded prefix", () => {
  const limit = "[".repeat(MAX_DEPTH) + "0" + "]".repeat(MAX_DEPTH);
  for (const decode of [parse, fromJson]) {
    decode(limit);
    assert.throws(() => decode("[" + limit + "]"), { kind: "DepthLimitExceeded" });
  }
  const path = "a.".repeat(MAX_DEPTH - 1) + "key";
  parse(path + ": 1");
  for (const suffix of [".more: 1", ": {}", ": []"]) {
    assert.throws(() => parse(path + suffix), { kind: "DepthLimitExceeded" });
  }
});

test("JSON encoders accept data including ordered maps and decimal values", () => {
  const value = new Map([["z", 9007199254740993n], ["1", [new Decimal(2), -0]]]);
  assert.equal(toJson(value), '{"z":9007199254740993,"1":[2.0,0]}');
  assert.equal(toJsonPretty(value), '{\n  "z": 9007199254740993,\n  "1": [\n    2.0,\n    0\n  ]\n}');
  assert.equal(toJson("a: 1"), '"a: 1"');
});

test("compact stringify folds object and Map entries", () => {
  const compact = value => stringify(value, { compact: true });
  const value = {
    server: new Map([["tls", { cert: "/a" }]]),
    items: [{ id: 1, ok: true }, { id: 2, ok: false }],
  };
  assert.equal(compact(value), 'server.tls.cert:"/a",items:[{id:1,ok:true},{id:2,ok:false}]');
  assert.equal(stringify(value, { compact: false }), stringify(value));
  assert.equal(compact({ a: { b: {} }, k: { a: 1, b: 2 }, "$x-y": [] }), "a.b:{},k:{a:1,b:2},$x-y:[]");
  assert.equal(compact({ "a.b": { "": "x\ny" } }), '"a.b"."":"x\\ny"');
  assert.equal(compact([{ a: { b: 1 } }]), "[{a.b:1}]");
  assert.equal(compact({}), "{}");
  assert.equal(compact(true), "true");
});

test("compact stringify counts every folded object toward the depth limit", () => {
  let value = 0;
  for (let i = 0; i < MAX_DEPTH; i++) value = { a: value };
  assert.equal(stringify(value, { compact: true }), "a.".repeat(MAX_DEPTH - 1) + "a:0");
  assert.throws(() => stringify({ a: value }, { compact: true }), RangeError);
  for (const child of [new Map([[1, 2]]), { "\ud800": 1 }, Object.assign(new Date(), { x: 1 })]) {
    assert.throws(() => stringify({ a: child }, { compact: true }), TypeError);
  }
});

test("all encoders validate nested values, keys and container depth", () => {
  for (const encode of [stringify, toJson, toJsonPretty, value => stringify(value, { compact: true })]) {
    for (const value of [NaN, Infinity, -Infinity]) {
      assert.throws(() => encode([value]), { name: "RangeError", message: "non-finite floating-point value" });
    }
    assert.throws(() => encode(2n ** 127n), RangeError);
    assert.throws(() => encode([{ a: "x\ny" }, ,]), TypeError);
    for (const value of ["\udfff", { "\ud800": 1 }, new Map([[1, 2]]), undefined, new Date()]) {
      assert.throws(() => encode([value]), TypeError);
    }
    let value = [{}];
    for (let i = 2; i < MAX_DEPTH; i++) value = [value];
    encode(value);
    assert.throws(() => encode([value]), RangeError);
    assert.throws(() => encode({ a: value }), RangeError);
  }
});

test("stringify omits braces only for nonempty root objects", () => {
  assert.equal(stringify({}), "{}\n");
  assert.equal(stringify(new Map()), "{}\n");
  assert.equal(stringify({ a: {}, b: [] }), "a: {}\nb: []\n");
  assert.equal(stringify(new Map([["x.y", true]])), '"x.y": true\n');
});

test("inline width counts Unicode scalars and allows only one nested flat object", () => {
  const text = "😀".repeat(73);
  assert.equal(stringify({ a: [text] }), `a: ["${text}"]\n`);
  assert.equal(stringify({ a: [text + "!"] }), `a: [\n  "${text}!",\n]\n`);
  assert.equal(stringify({ a: { b: { c: [1, {}] } } }), "a: { b: { c: [1, {}] } }\n");
  const object = { a: { b: { c: 1 } } };
  assert.equal(stringify([object, object]), "[{\n  a: { b: { c: 1 } }\n}, {\n  a: { b: { c: 1 } }\n}]\n");
  assert.equal(stringify([object, {}]), "[\n  {\n    a: { b: { c: 1 } }\n  },\n  {},\n]\n");
});

test("block strings keep separators outside raw text", () => {
  assert.equal(stringify("x\ny"), "\\\\x\n\\\\y\n");
  assert.equal(stringify({ a: "x\n\ty" }), "a:\n  \\\\x\n  \\\\\ty\n");
  assert.equal(stringify("x\ny\r"), '"x\\ny\\r"\n');
  const value = ["a\nb", "x\ny"];
  const expected = "[\n  \\\\a\n  \\\\b\n  ,\n  \\\\x\n  \\\\y\n]\n";
  assert.equal(stringify(value), expected);
  assert.deepEqual(parse(expected), value);
});
