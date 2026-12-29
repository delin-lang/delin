import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  Decimal, DelinError, MAX_DEPTH, format, formatJson, formatStr, fromJson,
  parse, parseDocument, renderValue, stringify, toJson, toJsonPretty,
} from "@delin-lang/delin";
import { tokenizeDelin } from "@delin-lang/delin/highlight";

const suite = new URL("../../conformance/", import.meta.url);
const read = file => readFileSync(new URL(file, suite), "utf8");

if (existsSync(suite)) {
  for (const group of ["valid", "invalid"]) {
    for (const name of readdirSync(new URL(group + "/", suite)).sort()) {
      if (!name.endsWith(".dln") || name.endsWith(".fmt.dln")) continue;
      const base = group + "/" + name.slice(0, -4);
      test(base, () => {
        const source = read(base + ".dln");
        if (group === "invalid") {
          assert.throws(() => parseDocument(source), DelinError);
          return;
        }
        const doc = parseDocument(source);
        const canonical = read(base + ".fmt.dln");
        const json = read(base + ".json");
        assert.equal(format(doc), canonical);
        assert.equal(format(canonical), canonical);
        assert.equal(toJsonPretty(doc) + "\n", json);
        assert.equal(toJson(canonical), toJson(doc));
        assert.equal(toJson(formatJson(json)), toJson(doc));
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
  const source = '\t\\\\東京 # raw\r\n"\\u0041\\q" # note\rx: \\\\bad';
  const tokens = tokenizeDelin(source);
  assert.equal(tokens.map(t => t.text).join(""), source);
  assert.deepEqual(tokens.map(t => [t.text, t.kind]), [
    ["\t", null], ["\\\\", "prefix"], ["東京 # raw", "raw"], ["\r\n", null],
    ['"', "string"], ["\\u0041", "escape"], ["\\q", "illegal"], ['"', "string"],
    [" ", null], ["# note", "comment"], ["\r", null],
    ["x", "key"], [":", "punct"], [" ", null], ["\\\\bad", "illegal"],
  ]);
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

test("documents preserve float identity across exponent thresholds", () => {
  const doc = fromJson("[100,1e2,-0.0,1e-4,1e-5,1e15,1e16,1e20,5e-324]");
  assert.equal(toJson(doc), "[100,100.0,0.0,0.0001,1e-5,1000000000000000.0,1e16,1e20,5e-324]");
  assert.equal(toJson(stringify(doc)), toJson(doc));
  assert.equal(toJson("[1000000000000000.25,1290.0e-1]"), "[1000000000000000.3,129.0]");
  assert.equal(stringify(129 / 2 ** 21), "6.151199340820313e-5\n");
  assert.equal(parse("2.5e-3"), 0.0025);
  assert.equal(renderValue([100, 100n, new Decimal(100), 0.125]), "[100, 100, 100.0, 0.125]\n");
  for (const v of [NaN, Infinity, -Infinity]) assert.throws(() => new Decimal(v), RangeError);
});

test("folded prefixes retain first-seen order and have independent scopes", () => {
  const source = 'p.z: 1, "200": 2, p."200": 3, "p.z": {}, other: { p.z: null }';
  const map = parse(source, { objectMode: "map", intMode: "bigint" });
  assert.deepEqual([...map.keys()], ["p", "200", "p.z", "other"]);
  assert.deepEqual([...map.get("p")], [["z", 1n], ["200", 3n]]);
  assert.equal(toJson(source), '{"p":{"z":1,"200":3},"200":2,"p.z":{},"other":{"p":{"z":null}}}');
  assert.equal(toJson(stringify(map)), toJson(source));
  assert.equal(formatJson('{"z":1,"200":2,"a.b":3}'), 'z: 1\n"200": 2\n"a.b": 3\n');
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

test("strict JSON rejects Delin extensions and decoded duplicate keys", () => {
  for (const src of ["", "# comment", "true: 1", "{a:1}", '{"a".b:1}', '{"a":1\r"b":2}',
    "[1,]", '{"a":1,}', "\\\\raw", "false # note"]) {
    parseDocument(src);
    assert.throws(() => fromJson(src), DelinError, src);
  }
  assert.throws(() => fromJson('{"a":0,"\\u0061":{}}'), { kind: "DuplicateKey" });
  assert.equal(formatJson('{\r\n""\r:\t"\\uD83D\\uDE00"\n}'), '"": "😀"\n');
  assert.equal(formatJson("{}"), "{}\n");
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
  assert.throws(() => stringify("\udfff"), TypeError);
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

test("inline width counts Unicode scalars and allows only one nested flat object", () => {
  const text = "😀".repeat(73);
  assert.equal(formatStr(`a:["${text}"]`), `a: ["${text}"]\n`);
  assert.equal(format(`a:["${text}!"]`), `a: [\n  "${text}!",\n]\n`);
  assert.equal(format("{a:{b:{c:[1,{}]}}}"), "{\n  a: { b: { c: [1, {}] } }\n}\n");
  assert.equal(format("[{a:{b:{c:1}}}, # next\n{}]"), "[\n  {\n    a: { b: { c: 1 } }\n  }, # next\n  {},\n]\n");
});

test("block separators and comments never become part of raw text", () => {
  const source = '[\r\\\\first\r,\r"a\\nb", # note\r"x\\ny"]';
  const expected = '[\n  \\\\first\n  ,\n  "a\\nb", # note\n  \\\\x\n  \\\\y\n]\n';
  assert.equal(format(source), expected);
  assert.equal(format(expected), expected);
  assert.deepEqual(parse(expected), ["first", "a\nb", "x\ny"]);
  assert.equal(format('"x\\ny" # root'), '"x\\ny" # root\n');
  assert.equal(format('a # key\n: "x\\ny" # value'), 'a: # key\n  "x\\ny" # value\n');
  assert.equal(format("[1 # one\n, # two\n2]"), "[\n  1, # one\n  # two\n  2,\n]\n");
});

const binary = fileURLToPath(new URL("../bin/delin.mjs", import.meta.url));
function run(args, input = "", status = 0) {
  const cwd = existsSync(suite) ? suite : new URL("..", import.meta.url);
  const result = spawnSync(process.execPath, [binary, ...args], { input, encoding: "utf8", cwd });
  assert.ifError(result.error);
  assert.equal(result.status, status, args.join(" ") + "\n" + result.stderr);
  return result;
}

test("command-line tool converts files and stdin and reports invalid input", () => {
  const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(run(["-V"]).stdout, `delin ${version}\n`);
  assert.match(run(["fmt", "--help"]).stdout, /delin fmt --check/);
  assert.equal(run(["to-json", "-c", "-"], "a:9007199254740993").stdout, '{"a":9007199254740993}\n');
  assert.equal(run(["to-json"], "a:1.0").stdout, '{\n  "a": 1.0\n}\n');
  assert.equal(run(["from-json"], '{"a":1.0}').stdout, "a: 1.0\n");
  if (existsSync(suite)) {
    assert.equal(run(["fmt", "--", "valid/03_root_scalar.dln"]).stdout, '"hello, delin!"\n');
    run(["fmt", "--check", "valid/03_root_scalar.fmt.dln", "-"], "a: 1\n");
  }
  assert.equal(run(["fmt", "--check"], "a:1", 1).stderr, "<stdin>: not formatted\n");
  assert.match(run(["check", "--", "--missing", "-"], "a:1,a:2", 1).stderr, /--missing:[\s\S]*<stdin>: duplicate key/);
  run(["check"], Buffer.from([0x22, 0xff, 0x22]), 1);
  run(["from-json"], "{a:1}", 1);
});

test("usage errors exit with status 2 before processing any files", () => {
  for (const args of [[], ["fmt", "-w"], ["fmt", "--write", "-"], ["fmt", "--check", "-w", "x"],
    ["fmt", "a", "b"], ["to-json", "a", "b"], ["check", "--compact"]]) {
    run(args, "", 2);
  }
});
