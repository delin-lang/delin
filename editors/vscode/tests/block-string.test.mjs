import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parse as parseValue } from "../../../js/src/index.mjs";
import {
  hasForbiddenBlockChar, normalizeNewlines, commonIndent, dedentLines, formatBlockLines,
  toggleBlockLines, convertQuotedStringToBlock, inferBlockIndent, buildPasteBlockEdit,
} from "../extension.js";

test("the web entrypoint needs no Node builtins or local modules", () => {
  const source = readFileSync(new URL("../extension.js", import.meta.url), "utf8");
  assert.doesNotMatch(source, /["']node:|require\s*\(\s*["']\.\.?\//);
});

test("only tab and LF survive control validation, CR is normalized only on paste", () => {
  for (let code = 0; code < 32; code++) {
    assert.equal(hasForbiddenBlockChar(String.fromCharCode(code)), code !== 9 && code !== 10);
  }
  assert.ok(hasForbiddenBlockChar("x\x7f"));
  assert.ok(hasForbiddenBlockChar("\uD800"));
  assert.ok(hasForbiddenBlockChar("\uDC00"));
  assert.equal(hasForbiddenBlockChar("π ~😀"), false);
  assert.equal(normalizeNewlines("a\rb\r\nc\n"), "a\nb\nc\n");
});

test("wrapping preserves relative indentation and round trips canonical lines", () => {
  const lines = [" \tquery", "", " \t  # raw", " \t\\path", ""];
  assert.equal(commonIndent(["  ", "\t"]), "");
  assert.equal(commonIndent([" \tx", "  y"]), " ");
  assert.deepEqual(dedentLines(["  a", "\t", "    b"]), ["a", "", "  b"]);
  const wrapped = toggleBlockLines(lines);
  assert.deepEqual(wrapped, { ok: true, mode: "wrap", lines: [
    " \t\\\\query", " \t\\\\", " \t\\\\  # raw", " \t\\\\\\path", " \t\\\\",
  ] });
  assert.equal(parseValue(wrapped.lines.join("\n")), "query\n\n  # raw\n\\path\n");
  const unwrapped = toggleBlockLines(wrapped.lines);
  assert.deepEqual(unwrapped, { ok: true, mode: "unwrap", lines });
  assert.deepEqual(toggleBlockLines(unwrapped.lines), wrapped);
});

test("toggle distinguishes blank, mixed and already marked lines", () => {
  assert.deepEqual(toggleBlockLines(["  \\\\a\u2028b\u2029c"]).lines, ["  a\u2028b\u2029c"]);
  assert.deepEqual(toggleBlockLines(["  ", "   "]).lines, ["  \\\\", "  \\\\"]);
  assert.deepEqual(toggleBlockLines(["  \\\\x", " ", "\t\\\\"]).lines, ["  x", " ", ""]);
  assert.deepEqual(toggleBlockLines(["\\\\x", "y"]).lines, ["\\\\\\\\x", "\\\\y"]);
  assert.equal(toggleBlockLines(["x", "\v"]).ok, false);
});

test("ideographic spaces count as content when dedenting and wrapping", () => {
  const lines = ["    x", "  \u3000"];
  assert.deepEqual(dedentLines(lines), ["  x", "\u3000"]);
  assert.deepEqual(toggleBlockLines(lines).lines, ["  \\\\  x", "  \\\\\u3000"]);
});

function applyEdit({ linePrefix, lineSuffix }, edit) {
  assert.ok(edit.ok);
  return linePrefix.slice(0, linePrefix.length - edit.trimPrefixChars) + edit.text + lineSuffix.slice(edit.trimSuffixChars);
}

test("inline conversion decodes JSON once and keeps delimiters outside the block", () => {
  const input = { linePrefix: "  query:  ", text: '"a\\nb\\n"', lineSuffix: " \t, next: true" };
  const edit = convertQuotedStringToBlock(input);
  assert.deepEqual(edit, {
    ok: true, matched: true, trimPrefixChars: 2, trimSuffixChars: 2, text: "\n    \\\\a\n    \\\\b\n    \\\\\n  ",
  });
  assert.deepEqual(parseValue(applyEdit(input, edit)), parseValue(input.linePrefix + input.text + input.lineSuffix));
});

test("conversion and paste exclude trailing horizontal whitespace from the value", () => {
  const input = { linePrefix: "key: ", lineSuffix: " \t", text: '"x "', clipboardText: "x " };
  for (const edit of [convertQuotedStringToBlock(input), buildPasteBlockEdit(input)]) {
    assert.equal(parseValue(applyEdit(input, edit)).key, "x ");
  }
});

test("conversion skips quoted key segments", () => {
  for (const [linePrefix, text, lineSuffix] of [
    ["", '"k"', ": 1"], ["", '"a"', '."b": 1'], ["a.", '"b"', ": 1"],
    ["a. \t", '"b"', ""], ["", '"a"', ' \t."b": 1'],
  ]) {
    assert.deepEqual(convertQuotedStringToBlock({ linePrefix, text, lineSuffix }), { ok: false, matched: false });
  }
});

test("standalone regex, empty string and array elements preserve exact values", () => {
  for (const value of ["^\\d+\\s+\"#\"$", "", "\n\tline\n"]) {
    const input = { linePrefix: "  ", text: JSON.stringify(value), lineSuffix: "  ]" };
    const edit = convertQuotedStringToBlock(input);
    assert.equal(edit.trimPrefixChars, input.linePrefix.length);
    assert.ok(applyEdit(input, edit).startsWith("  \\\\"));
    assert.equal(edit.text, formatBlockLines(value.split("\n"), "  ") + "\n  ");
    assert.deepEqual(parseValue("[\n" + applyEdit(input, edit)), [value]);
  }
});

test("conversion distinguishes non-strings and malformed JSON from forbidden values", () => {
  for (const text of ["null", "42", '"bad\\x"', '"a" "b"']) {
    assert.deepEqual(convertQuotedStringToBlock({ text }), { ok: false, matched: false });
  }
  for (const text of ['"a\\rb"', '"\\u007f"', '"\\b"', '"\\uD800"']) {
    const edit = convertQuotedStringToBlock({ text });
    assert.equal(edit.matched, true);
    assert.equal(edit.ok, false);
  }
});

test("indent inference ignores quoted hashes, escaped quotes and raw punctuation", () => {
  assert.equal(inferBlockIndent(""), "");
  for (const line of ['  "a\\"#b": # note', "  [", "  {", "  x, # end"]) {
    assert.equal(inferBlockIndent(line, "\t"), "  \t");
  }
  assert.equal(inferBlockIndent("\t\\\\raw:"), "\t");
  assert.equal(inferBlockIndent("  x # :"), "  ");
});

test("paste after a key, below a key or on an indented line yields the same value", () => {
  for (const [before, linePrefix, indent] of [
    ["", "key:  ", "  "], ["key:\r\n", "", "  "], ["key:\r\n", "\t", "\t"],
  ]) {
    const input = {
      clipboardText: "  a\r\n    b\r\r\n", linePrefix, lineSuffix: "  # end", prevLineText: "key:", eol: "\r\n",
    };
    const output = before + applyEdit(input, buildPasteBlockEdit(input));
    assert.equal(output, "key:\r\n" + formatBlockLines(["a", "  b", ""], indent, "\r\n") + "\r\n" +
      (before ? indent : "") + "# end");
    assert.equal(parseValue(output).key, "a\n  b\n");
  }
});

test("paste dedents at an empty marker but preserves raw spaces within content", () => {
  for (const [prefix, expected] of [["", "a\n  b!"], ["start", "start  a\n    b!"]]) {
    const input = { linePrefix: "  \\\\" + prefix, lineSuffix: "!", clipboardText: "  a\n    b\n" };
    assert.equal(parseValue(applyEdit(input, buildPasteBlockEdit(input))), expected);
  }
});

test("paste from inside a block to column zero keeps the following member separate", () => {
  const input = { linePrefix: "  \\\\x", lineSuffix: "b: 42", clipboardText: "y\nz", breakBeforeSuffix: true };
  const output = "a:\n" + applyEdit(input, buildPasteBlockEdit(input));
  assert.deepEqual(parseValue(output), parseValue('a: "xy\\nz"\nb: 42'));
});

test("paste strips one whole-line terminator and preserves a lone newline", () => {
  for (const [clipboardText, expected] of [["a\n", "a"], ["\n", "\n"], ["a\n\n", "a\n"]]) {
    const edit = buildPasteBlockEdit({ clipboardText, linePrefix: "", lineSuffix: "" });
    assert.equal(parseValue(edit.text), expected);
  }
  assert.deepEqual(buildPasteBlockEdit({ clipboardText: "" }), { ok: false, reason: "Clipboard is empty." });
  assert.equal(buildPasteBlockEdit({ clipboardText: "a\n\x00" }).ok, false);
});
