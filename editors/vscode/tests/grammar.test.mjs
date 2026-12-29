import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

function readJson(path) {
  return JSON.parse(readFileSync(new URL("../" + path, import.meta.url), "utf8"));
}

const manifest = readJson("package.json");
const config = readJson("language-configuration.json");
const grammar = readJson("syntaxes/delin.tmLanguage.json");

test("extension registers the standalone Delin grammar and configuration", () => {
  assert.equal(manifest.name, "vscode-delin");
  assert.equal(manifest.displayName, "Delin");
  assert.equal(manifest.description, "Syntax highlighting, live diagnostics, formatting, and block string editing for Delin (.dln)");
  assert.equal(manifest.version, "0.1.0");
  assert.equal(manifest.license, "MIT OR Apache-2.0");
  assert.deepEqual(manifest.repository, { type: "git", url: "https://github.com/delin-lang/delin" });
  assert.deepEqual(manifest.engines, { vscode: "^1.85.0" });
  assert.deepEqual(manifest.categories, ["Programming Languages"]);
  assert.equal(manifest.main, "./extension.js");
  assert.equal(manifest.browser, manifest.main);
  assert.deepEqual(manifest.scripts, { test: "node --test tests/*.test.mjs" });
  assert.equal(manifest.dependencies, undefined);
  assert.equal(manifest.devDependencies, undefined);
  assert.equal(manifest.contributes.keybindings, undefined);
  assert.deepEqual(manifest.contributes.commands, [
    { command: "delin.toggleBlockString", title: "Toggle \\\\ Block String", category: "Delin" },
    { command: "delin.pasteAsBlockString", title: "Paste as \\\\ Block String", category: "Delin" },
  ]);
  assert.deepEqual(manifest.contributes.menus, {
    "editor/context": [
      { command: "delin.toggleBlockString", when: "editorLangId == delin", group: "delin@1" },
      { command: "delin.pasteAsBlockString", when: "editorLangId == delin", group: "delin@2" },
    ],
  });
  assert.deepEqual(manifest.contributes.languages, [{
    id: "delin", aliases: ["Delin", "delin"], extensions: [".dln"],
    configuration: "./language-configuration.json",
  }]);
  assert.deepEqual(manifest.contributes.grammars, [{
    language: "delin", scopeName: "source.delin", path: "./syntaxes/delin.tmLanguage.json",
    tokenTypes: { "support.type.property-name.quoted.delin": "string" },
  }]);
  assert.ok(grammar.$schema);
  assert.equal(grammar.name, "Delin");
  assert.equal(grammar.scopeName, "source.delin");
  assert.deepEqual(grammar.fileTypes, ["dln"]);
});

test("Enter continues only lines starting with a block marker after indentation", () => {
  const [rule] = config.onEnterRules;
  assert.deepEqual(rule.action, { indent: "none", appendText: "\\\\" });
  const before = new RegExp(rule.beforeText);
  for (const line of ["\\\\", " \t\\\\text", "\\\\# raw", "\\\\a\u2028b"]) assert.match(line, before);
  for (const line of ["", "  \\single", "key: \\\\", "# \\\\"]) assert.doesNotMatch(line, before);
});

test("language configuration pairs, folding markers and word selection", () => {
  const brackets = [["{", "}"], ["[", "]"]];
  assert.deepEqual(config.comments, { lineComment: "#" });
  assert.deepEqual(config.brackets, brackets);
  assert.deepEqual(config.surroundingPairs, [...brackets, ['"', '"']]);
  assert.deepEqual(config.autoClosingPairs, [
    { open: "{", close: "}" }, { open: "[", close: "]" },
    { open: '"', close: '"', notIn: ["string", "comment"] },
  ]);
  const { start, end } = config.folding.markers;
  for (const [open, close] of brackets) {
    assert.match("items: " + open, new RegExp(start));
    assert.match("  " + close, new RegExp(end));
  }
  assert.match("routes: [{", new RegExp(start));
  assert.match("}]", new RegExp(end));
  assert.doesNotMatch("}, {", new RegExp(start));
  assert.doesNotMatch("}, {", new RegExp(end));
  const words = "server.http-port $ref -42 0.25 1e-5 1.5E+3";
  assert.deepEqual(words.match(new RegExp(config.wordPattern, "g")),
    ["server", "http-port", "$ref", "-42", "0.25", "1e-5", "1.5E+3"]);
});

test("all grammar expressions compile and includes resolve", () => {
  function check(rule) {
    for (const field of ["match", "begin", "end"]) {
      if (field in rule) assert.doesNotThrow(() => new RegExp(rule[field], "u"));
    }
    if (rule.include) assert.ok(grammar.repository[rule.include.slice(1)], rule.include);
    for (const child of rule.patterns ?? []) check(child);
    for (const child of Object.values(rule.repository ?? {})) check(child);
  }
  check(grammar);
});

function* expand(rule) {
  if (rule.include) yield* expand(grammar.repository[rule.include.slice(1)]);
  else if (rule.match || rule.begin) yield rule;
  else for (const child of rule.patterns) yield* expand(child);
}

// Search the whole line so anchors and lookbehinds retain their original context.
function nextMatch(frame, line, offset) {
  let best;
  function consider(rule, source, ending) {
    const regex = new RegExp(source, "dg");
    regex.lastIndex = offset;
    const match = regex.exec(line);
    if (match && (!best || match.index < best.match.index)) {
      best = { rule, match, ending };
    }
  }
  // An end pattern wins ties, then the first declared pattern wins.
  if (frame.end) consider(frame, frame.end, true);
  for (const pattern of frame.patterns) {
    for (const rule of expand(pattern)) consider(rule, rule.match ?? rule.begin, false);
  }
  return best;
}

function tokenizeLine(line, stack) {
  const tokens = [];
  let offset = 0;
  function emit(until, scope) {
    if (scope && until > offset) tokens.push([line.slice(offset, until), scope]);
    offset = until;
  }

  while (offset < line.length || stack.at(-1)?.end) {
    const frame = stack.at(-1);
    const hit = nextMatch(frame, line, offset);
    emit(hit?.match.index ?? line.length, frame.name);
    if (!hit) break;

    const { rule, match, ending } = hit;
    const captures = (ending ? rule.endCaptures : rule.beginCaptures) ?? rule.captures;
    const scope = rule.name ?? frame.name;
    // Delin uses disjoint captures in source order. Keep the innermost scope.
    for (const [group, capture] of Object.entries(captures ?? {})) {
      const range = match.indices[group];
      if (!range) continue;
      emit(range[0], scope);
      emit(range[1], capture.name);
    }
    emit(match.indices[0][1], scope);
    if (ending) stack.pop();
    else if (rule.begin) stack.push(rule);
    else assert.ok(match[0].length, "empty match cannot advance the tokenizer");
  }
  return tokens;
}

function checkLines(...cases) {
  const stack = [{ patterns: grammar.patterns }];
  for (const [line, ...expected] of cases) {
    assert.deepEqual(tokenizeLine(line, stack), expected, line);
  }
  assert.equal(stack.length, 1, "unclosed grammar rule");
}

const key = "support.type.property-name.delin";
const meta = "support.type.property-name.meta.delin";
const quotedKey = "support.type.property-name.quoted.delin";
const string = "string.quoted.double.delin";
const boolean = "constant.language.boolean.delin";
const integer = "constant.numeric.integer.delin";
const float = "constant.numeric.float.delin";
const escape = "constant.character.escape.delin";
const invalid = "invalid.illegal.unknown-escape.delin";
const begin = ['"', "punctuation.definition.string.begin.delin"];
const end = ['"', "punctuation.definition.string.end.delin"];
const dot = [".", "punctuation.accessor.dot.delin"];
const colon = [":", "punctuation.separator.dictionary.key-value.delin"];
const comma = [",", "punctuation.separator.delimiter.delin"];
const arrayOpen = ["[", "punctuation.definition.array.begin.delin"];
const arrayClose = ["]", "punctuation.definition.array.end.delin"];
const objectOpen = ["{", "punctuation.definition.dictionary.begin.delin"];
const objectClose = ["}", "punctuation.definition.dictionary.end.delin"];

test("service paths distinguish folded dots from quoted key content", () => {
  checkLines(
    ["a\r: 1 # x\rb: 2", ["a", key], colon, ["1", integer],
      ["#", "punctuation.definition.comment.delin"], [" x\rb: 2", "comment.line.number-sign.delin"]],
    ['{a:1,"}":2}', objectOpen, ["a", key], colon, ["1", integer], comma,
      begin, ["}", quotedKey], end, colon, ["2", integer], objectClose],
    ["server.http : 80 # port", ["server", key], dot, ["http", key], colon, ["80", integer],
      ["#", "punctuation.definition.comment.delin"], [" port", "comment.line.number-sign.delin"]],
    ['"http.status": "a:b"', begin, ["http.status", quotedKey], end, colon, begin, ["a:b", string], end],
    ['log."a\\"b": true', ["log", key], dot, begin, ["a", quotedKey], ['\\"', escape],
      ["b", quotedKey], end, colon, ["true", boolean]],
  );
});

test("catalog block lines consume SQL, escapes and comment markers literally", () => {
  const marker = ["\\\\", "punctuation.definition.string.block.delin"];
  const block = "string.unquoted.block.delin";
  checkLines(
    ["query:", ["query", key], colon],
    ["\r\\\\raw", marker, ["raw", block]],
    ["\\\\a\rb", ["\\\\a\rb", "invalid.illegal.block-string.delin"]],
    ["  \\\\SELECT * FROM db", marker, ["SELECT * FROM db", block]],
    ["\\\\\\d+\\.\\d+ # not comment", marker, ["\\d+\\.\\d+ # not comment", block]],
    ["a: \\\\bad", ["a", key], colon, ["\\\\bad", "invalid.illegal.block-string.delin"]],
  );
});

test("nested arrays and objects preserve delimiters", () => {
  checkLines(
    ["[{a: [1]},", arrayOpen, objectOpen, ["a", key], colon, arrayOpen, ["1", integer],
      arrayClose, objectClose, comma],
    [" {b: {}}]", objectOpen, ["b", key], colon, objectOpen, objectClose, objectClose, arrayClose],
  );
});

test("JSON Schema meta segments and quoted references", () => {
  checkLines(
    ['$schema: "schema"', ["$schema", meta], colon, begin, ["schema", string], end],
    ['$defs.item: { $ref: "#/item" }', ["$defs", meta], dot, ["item", key], colon,
      objectOpen, ["$ref", meta], colon, begin, ["#/item", string], end, objectClose],
  );
});

test("only a path followed by a colon takes precedence over scalar values", () => {
  checkLines(["true: false", ["true", key], colon, ["false", boolean]]);
  checkLines(["true", ["true", boolean]]);
  checkLines(["null", ["null", "constant.language.null.delin"]]);
  checkLines(['"hello"', begin, ["hello", string], end]);
  checkLines(['["a:b"]', arrayOpen, begin, ["a:b", string], end, arrayClose]);
});

test("unclosed strings release the next line even when the opening quote ends the line", () => {
  checkLines(
    ['name: "unfinished', ["name", key], colon, begin, ["unfinished", string]],
    ["port: 80", ["port", key], colon, ["80", integer]],
    ['name: "', ["name", key], colon, begin],
    ["port: 80", ["port", key], colon, ["80", integer]],
  );
});

test("long bare words and dotted paths without a colon finish promptly", () => {
  const start = performance.now();
  checkLines(["a".repeat(20_000)], ["a.".repeat(10_000)]);
  assert.ok(performance.now() - start < 1000, "key path scanning took over a second");
});

test("quoted strings consume valid escapes before the unknown escape fallback", () => {
  checkLines(['"\\"\\\\\\n\\u0041\\x\\u123"', begin, ['\\"', escape], ["\\\\", escape],
    ["\\n", escape], ["\\u0041", escape], ["\\x", invalid], ["\\u", invalid], ["123", string], end]);
});

test("numbers adjacent to extra signs are not highlighted", () => {
  checkLines(
    ["date: 2026-12-28", ["date", key], colon],
    ["region: us-east-1", ["region", key], colon],
    ["port: +8080", ["port", key], colon],
    ["neg: --42", ["neg", key], colon],
  );
});

test("RFC 8259 integers, fractions and exponents", () => {
  checkLines(["[0, -42, 0.25, -0.25, 1e-5, 1.5E+3]", arrayOpen, ["0", integer], comma,
    ["-42", integer], comma, ["0.25", float], comma, ["-0.25", float], comma,
    ["1e-5", float], comma, ["1.5E+3", float], arrayClose]);
});
