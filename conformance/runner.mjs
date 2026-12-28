#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

function usage() {
  console.error('Usage: runner.mjs --decoder "<cmd>" [--formatter "<cmd>"] [--from-json "<cmd>"] [--suite <dir>]');
  process.exit(2);
}

const options = new Map();
for (let i = 2; i < process.argv.length; i += 2) {
  const flag = process.argv[i];
  const arg = process.argv[i + 1];
  if (!["--decoder", "--formatter", "--from-json", "--suite"].includes(flag)
      || !arg?.trim() || arg.startsWith("--")) usage();
  options.set(flag, arg);
}
const decoder = options.get("--decoder");
if (!decoder) usage();
const formatter = options.get("--formatter");
const fromJson = options.get("--from-json");
const suite = options.get("--suite") ?? dirname(fileURLToPath(import.meta.url));

function parseJson(text) {
  let pos = 0;
  function fail(reason) {
    throw new SyntaxError(reason + " at JSON offset " + pos);
  }

  function whitespace() {
    while (/[ \t\r\n]/.test(text[pos])) pos++;
  }

  function take(token) {
    whitespace();
    if (!text.startsWith(token, pos)) return false;
    pos += token.length;
    return true;
  }

  // Only decode individual string tokens with JSON.parse, keeping numbers lossless.
  function string() {
    if (!take('"')) fail("expected string");
    const start = pos - 1;
    while (pos < text.length) {
      const ch = text[pos++];
      if (ch === "\\") pos++;
      if (ch === '"') {
        const decoded = JSON.parse(text.slice(start, pos));
        if (/[\uD800-\uDFFF]/u.test(decoded)) fail("unpaired surrogate");
        return decoded;
      }
    }
    fail("unterminated string");
  }

  const number = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
  function value() {
    if (take("null")) return { kind: "null" };
    if (take("true")) return { kind: "bool", value: true };
    if (take("false")) return { kind: "bool", value: false };
    if (text[pos] === '"') return { kind: "string", value: string() };
    if (take("[")) {
      const items = [];
      if (!take("]")) {
        do {
          items.push(value());
        } while (take(","));
        if (!take("]")) fail("expected ]");
      }
      return { kind: "array", items };
    }
    if (take("{")) {
      const entries = new Map();
      if (!take("}")) {
        do {
          const key = string();
          if (entries.has(key)) fail("duplicate key " + key);
          if (!take(":")) fail("expected :");
          entries.set(key, value());
        } while (take(","));
        if (!take("}")) fail("expected }");
      }
      return { kind: "object", entries };
    }

    number.lastIndex = pos;
    const raw = number.exec(text)?.[0];
    if (!raw) fail("expected value");
    pos += raw.length;
    if (!/[.eE]/.test(raw)) return { kind: "int", value: BigInt(raw) };
    const decimal = Number(raw);
    if (!Number.isFinite(decimal)) fail("non-finite float");
    return { kind: "float", value: decimal };
  }

  const root = value();
  whitespace();
  if (pos !== text.length) fail("trailing data");
  return root;
}

function equal(a, b) {
  if (a.kind !== b.kind) return false;
  if (a.kind === "array") {
    return a.items.length === b.items.length && a.items.every((item, i) => equal(item, b.items[i]));
  }
  if (a.kind === "object") {
    if (a.entries.size !== b.entries.size) return false;
    for (const [key, item] of a.entries) {
      if (!b.entries.has(key) || !equal(item, b.entries.get(key))) return false;
    }
    return true;
  }
  return a.value === b.value;
}

const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

function run(cmd, input, reject = false) {
  const { status, stdout, stderr, error, signal } = spawnSync(cmd, { shell: true, input });
  if (error) throw error;
  if (status === null) throw new Error(cmd + " terminated by " + signal);
  if (reject && status === 0) throw new Error(cmd + " accepted invalid input");
  if (!reject && status !== 0) throw new Error(cmd + " exited " + status + " " + stderr.toString("utf8").trim());
  if (!reject) return utf8.decode(stdout);
}

function checkValid(base, input, check) {
  const json = readFileSync(base + ".json", "utf8");
  const expected = parseJson(json);
  check("decoder", () => {
    if (!equal(parseJson(run(decoder, input)), expected)) throw new Error("value mismatch");
  });
  if (formatter) check("formatter", () => {
    const formatted = run(formatter, input);
    if (run(formatter, formatted) !== formatted) throw new Error("formatting is not idempotent");
    if (formatted !== readFileSync(base + ".fmt.dln", "utf8")) throw new Error("format mismatch");
  });
  if (fromJson) check("from-json", () => {
    const output = run(fromJson, json);
    if (!equal(parseJson(run(decoder, output)), expected)) throw new Error("JSON round-trip mismatch");
  });
}

let passed = 0;
let failed = 0;
for (const group of ["valid", "invalid"]) {
  const dir = join(suite, group);
  const stems = readdirSync(dir)
    .filter(name => name.endsWith(".dln") && (group === "invalid" || !name.endsWith(".fmt.dln")))
    .map(name => name.slice(0, -4))
    .sort();
  for (const stem of stems) {
    const base = join(dir, stem);
    const errors = [];
    function check(label, action) {
      try {
        action();
      } catch (error) {
        errors.push(label + ": " + error.message);
      }
    }
    try {
      const input = readFileSync(base + ".dln", "utf8");
      if (group === "valid") {
        checkValid(base, input, check);
      } else {
        check("decoder", () => run(decoder, input, true));
        if (formatter) check("formatter", () => run(formatter, input, true));
      }
    } catch (error) {
      errors.push(error.message);
    }
    if (errors.length === 0) {
      console.log("PASS", group, stem);
      passed++;
    } else {
      console.error("FAIL", group, stem, errors.join("; "));
      failed++;
    }
  }
}
console.log(passed + " passed, " + failed + " failed");
if (failed) process.exitCode = 1;
