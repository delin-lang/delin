import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { activate } from "../extension.js";
import { renderBundle } from "../scripts/bundle.mjs";

const EndOfLine = { LF: 1, CRLF: 2 };

function document(text, name = "test.dln", languageId = "delin") {
  return {
    uri: new URL("file:///" + name),
    languageId,
    text,
    reads: 0,
    eol: text.includes("\r\n") ? EndOfLine.CRLF : EndOfLine.LF,
    getText() {
      this.reads++;
      return this.text;
    },
    positionAt(offset) {
      assert.ok(offset >= 0 && offset <= this.text.length);
      const lines = this.text.slice(0, offset).split(/\r\n?|\n/);
      return { line: lines.length - 1, character: lines.at(-1).length };
    },
  };
}

function range(line, character, endLine, endCharacter) {
  return { start: { line, character }, end: { line: endLine, character: endCharacter } };
}

function start(...textDocuments) {
  const diagnostics = new Map();
  const deleteCalls = [];
  const context = { subscriptions: [] };
  const events = {};
  const listen = name => callback => {
    events[name] = callback;
    return { dispose() { delete events[name]; } };
  };
  activate(context, {
    EndOfLine,
    DiagnosticSeverity: { Error: 0 },
    Range: function (start, end) { return { start, end }; },
    Diagnostic: function (range, message, severity) { return { range, message, severity }; },
    DiagnosticRelatedInformation: function (location, message) { return { location, message }; },
    Location: function (uri, range) { return { uri, range }; },
    TextEdit: { replace: (range, newText) => ({ range, newText }) },
    languages: {
      createDiagnosticCollection(name) {
        assert.equal(name, "delin");
        return {
          set: (uri, entries) => diagnostics.set(uri.toString(), entries),
          has: uri => diagnostics.has(uri.toString()),
          delete(uri) {
            deleteCalls.push(uri);
            diagnostics.delete(uri.toString());
          },
          dispose: () => diagnostics.clear(),
        };
      },
      registerDocumentFormattingEditProvider(language, provider) {
        assert.equal(language, "delin");
        return listen("format")(provider.provideDocumentFormattingEdits);
      },
    },
    workspace: {
      textDocuments,
      onDidOpenTextDocument: listen("open"),
      onDidChangeTextDocument: listen("change"),
      onDidSaveTextDocument: listen("save"),
      onDidCloseTextDocument: listen("close"),
    },
    commands: { registerCommand: (name, callback) => listen(name)(callback) },
  });
  return {
    events,
    deleteCalls,
    issues: doc => diagnostics.get(doc.uri.toString()),
    dispose() {
      for (const subscription of context.subscriptions) subscription.dispose();
    },
  };
}

test("the checked-in extension matches the bundle sources", () => {
  assert.equal(readFileSync(new URL("../extension.js", import.meta.url), "utf8"), renderBundle());
});

test("activation checks only Delin documents and maps both duplicate spans in UTF-16", () => {
  const doc = document('"😀".key: 1\r\n"😀".key: 2');
  const other = document("a: ]", "other.txt", "plaintext");
  const { issues } = start(doc, other);
  assert.equal(other.reads, 0);
  assert.equal(issues(other), undefined);
  assert.deepEqual(issues(doc), [{
    range: range(1, 5, 1, 8),
    message: 'duplicate key "key"',
    severity: 0,
    source: "delin",
    code: "DuplicateKey",
    relatedInformation: [{
      location: { uri: doc.uri, range: range(0, 5, 0, 8) },
      message: "previous definition here",
    }],
  }]);
});

test("opening a document maps parser spans including CJK, astral characters and EOF", () => {
  const { events, issues } = start();
  for (const [text, code, expected] of [
    ["a: ]", "Syntax", range(0, 3, 0, 4)],
    ['a: 1\r\n"中😀": 😀', "UnexpectedChar", range(1, 7, 1, 9)],
    ['a: "\\q"', "InvalidEscape", range(0, 4, 0, 6)],
    ["a: 1e999", "NumberOutOfRange", range(0, 3, 0, 8)],
    ["[".repeat(129) + "]".repeat(129), "DepthLimitExceeded", range(0, 128, 0, 129)],
    ["a: 1\na.b: 2", "PathConflict", range(1, 0, 1, 1)],
    ["a: {}\na.b: 2", "ReopenedExplicitObject", range(1, 0, 1, 1)],
    ["a: ", "UnexpectedEof", range(0, 3, 0, 3)],
    ["a:\n", "UnexpectedEof", range(1, 0, 1, 0)],
  ]) {
    const doc = document(text);
    events.open(doc);
    const [diagnostic] = issues(doc);
    assert.equal(diagnostic.code, code);
    assert.deepEqual(diagnostic.range, expected, code);
  }
});

test("changes debounce independently by URI and read the latest text once", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { events, issues } = start();
  const a = document("a: 1");
  const b = document("b: ]", "b.dln");
  events.change({ document: a });
  events.change({ document: b });
  t.mock.timers.tick(100);
  const latest = document("a: ");
  events.change({ document: latest });
  latest.text = "a: ]";
  t.mock.timers.tick(50);
  assert.equal(issues(b)[0].code, "Syntax");
  assert.equal(a.reads, 0);
  t.mock.timers.tick(99);
  assert.equal(latest.reads, 0);
  t.mock.timers.tick(1);
  assert.equal(issues(latest)[0].code, "Syntax");
  assert.equal(latest.reads, 1);
});

test("save validates immediately and close cancels work and removes diagnostics", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const doc = document("a: ");
  const { events, issues } = start(doc);
  doc.text = "a: 1";
  events.change({ document: doc });
  events.save(doc);
  assert.equal(issues(doc), undefined);
  t.mock.timers.tick(150);
  assert.equal(doc.reads, 2);
  doc.text = "a: ]";
  events.save(doc);
  assert.equal(issues(doc)[0].code, "Syntax");
  events.change({ document: doc });
  events.close(doc);
  assert.equal(issues(doc), undefined);
  t.mock.timers.tick(150);
  assert.equal(doc.reads, 3);
});

test("plaintext document events never delete absent diagnostics", () => {
  const doc = document("a: ]", "other.txt", "plaintext");
  const { events, deleteCalls } = start();
  events.open(doc);
  events.change({ document: doc });
  events.save(doc);
  events.close(doc);
  assert.deepEqual(deleteCalls, []);
});

test("switching languages clears diagnostics and cancels pending validation", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const event of ["open", "change", "save"]) {
    const doc = document("a: ]");
    const { events, issues, deleteCalls } = start(doc);
    events.change({ document: doc });
    doc.languageId = "plaintext";
    events[event](event === "change" ? { document: doc } : doc);
    assert.equal(issues(doc), undefined);
    assert.deepEqual(deleteCalls, [doc.uri]);
    t.mock.timers.tick(150);
    assert.equal(doc.reads, 1);
  }
});

test("disposing subscriptions cancels all timers and releases registrations", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const a = document("a: ]");
  const b = document("b: ]", "b.dln");
  const { events, issues, dispose } = start(a, b);
  events.change({ document: a });
  events.change({ document: b });
  dispose();
  t.mock.timers.tick(150);
  assert.deepEqual(events, {});
  assert.equal(issues(a), undefined);
  assert.equal(issues(b), undefined);
  assert.equal(a.reads, 1);
  assert.equal(b.reads, 1);
});

test("formatting replaces the whole document once and preserves line endings", () => {
  const { events } = start();
  for (const eol of ["\n", "\r\n"]) {
    const doc = document("a:1" + eol + "b:2");
    const newText = "a: 1" + eol + "b: 2" + eol;
    assert.deepEqual(events.format(doc), [{ range: range(0, 0, 1, 3), newText }]);
    assert.deepEqual(events.format(document(newText)), []);
  }
  assert.deepEqual(events.format(document("a: ]")), []);
});
