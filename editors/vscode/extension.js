"use strict";

const marker = "\\\\";
const blockLine = /^([ \t]*)\\\\([\s\S]*)$/;

function hasForbiddenBlockChar(text) {
  return /[\x00-\x08\x0b-\x1f\x7f]|\p{Surrogate}/u.test(text);
}

function normalizeNewlines(text) {
  return text.replace(/\r\n?/g, "\n");
}

function leadingIndent(line) {
  return line.match(/^[ \t]*/)[0];
}

function sharedPrefix(lines) {
  if (!lines.length) return "";
  let prefix = leadingIndent(lines[0]);
  for (const line of lines) {
    let i = 0;
    while (i < prefix.length && prefix[i] === line[i]) i++;
    prefix = prefix.slice(0, i);
    if (!prefix) break;
  }
  return prefix;
}

function commonIndent(lines) {
  return sharedPrefix(lines.filter(line => !/^[ \t]*$/.test(line)));
}

function dedentLines(lines) {
  const indent = commonIndent(lines);
  return lines.map(line => /^[ \t]*$/.test(line) ? "" : line.slice(indent.length));
}

function formatBlockLines(lines, indent, eol = "\n") {
  return lines.map(line => indent + marker + line).join(eol);
}

function toggleBlockLines(lines) {
  const content = lines.filter(line => !/^[ \t]*$/.test(line));
  if (content.length && content.every(line => blockLine.test(line))) {
    const unwrapped = lines.map(line => {
      const match = line.match(blockLine);
      if (!match) return line;
      return match[2] ? match[1] + match[2] : "";
    });
    return { ok: true, mode: "unwrap", lines: unwrapped };
  }
  if (lines.some(hasForbiddenBlockChar)) {
    return { ok: false, reason: "Delin \\\\ block strings cannot contain unpaired surrogates or control characters other than tab." };
  }
  const indent = sharedPrefix(content.length ? content : lines);
  const wrapped = lines.map(line => indent + marker + (/^[ \t]*$/.test(line) ? "" : line.slice(indent.length)));
  return { ok: true, mode: "wrap", lines: wrapped };
}

// A trailing delimiter or comment would otherwise become part of the raw value.
function placeBlock(lines, linePrefix, lineSuffix, indentUnit, eol, inline, replaceIndent) {
  const baseIndent = leadingIndent(linePrefix);
  const blockIndent = inline ? baseIndent + indentUnit : baseIndent;
  const suffix = lineSuffix.replace(/^[ \t]+/, "");
  return {
    ok: true,
    trimPrefixChars: inline ? linePrefix.match(/[ \t]*$/)[0].length : replaceIndent,
    trimSuffixChars: lineSuffix.length - suffix.length,
    text: (inline ? eol : "") + formatBlockLines(lines, blockIndent, eol) + (suffix ? eol + baseIndent : ""),
  };
}

function convertQuotedStringToBlock({ text, linePrefix, lineSuffix, indentUnit = "  ", eol = "\n" }) {
  const quoted = text.trim();
  const unmatched = { ok: false, matched: false };
  if (!quoted.startsWith('"') || !quoted.endsWith('"')) return unmatched;
  if (/\.[ \t]*$/.test(linePrefix) || /^[ \t]*[:.]/.test(lineSuffix)) return unmatched;
  let value;
  try {
    value = JSON.parse(quoted);
  } catch {
    return unmatched;
  }
  if (typeof value !== "string") return unmatched;
  if (hasForbiddenBlockChar(value)) {
    return { ok: false, matched: true, reason: "String contains an unpaired surrogate or a forbidden control character." };
  }
  const inline = linePrefix.trim().length > 0;
  return { matched: true, ...placeBlock(value.split("\n"), linePrefix, lineSuffix, indentUnit, eol, inline, linePrefix.length) };
}

function inferBlockIndent(prevLineText, indentUnit = "  ") {
  if (!prevLineText) return "";
  const indent = leadingIndent(prevLineText);
  if (blockLine.test(prevLineText)) return indent;
  let quoted = false;
  for (let i = 0; i < prevLineText.length; i++) {
    const char = prevLineText[i];
    if (quoted && char === "\\") i++;
    else if (char === '"') quoted = !quoted;
    else if (!quoted && char === "#") {
      prevLineText = prevLineText.slice(0, i);
      break;
    }
  }
  return !quoted && /[:\[{,]$/.test(prevLineText.trimEnd()) ? indent + indentUnit : indent;
}

function buildPasteBlockEdit({
  clipboardText, linePrefix, lineSuffix, breakBeforeSuffix = false, prevLineText = "", indentUnit = "  ", eol = "\n",
}) {
  let normalized = normalizeNewlines(clipboardText);
  if (!normalized) return { ok: false, reason: "Clipboard is empty." };
  if (normalized.length > 1 && normalized.endsWith("\n")) normalized = normalized.slice(0, -1);
  if (hasForbiddenBlockChar(normalized)) {
    return { ok: false, reason: "Clipboard contains an unpaired surrogate or a forbidden control character." };
  }
  const rawLines = normalized.split("\n");
  const match = linePrefix.match(blockLine);
  if (match) {
    const lines = match[2] ? rawLines : dedentLines(rawLines);
    const rest = lines.length > 1 ? eol + formatBlockLines(lines.slice(1), match[1], eol) : "";
    return { ok: true, trimPrefixChars: 0, trimSuffixChars: 0, text: lines[0] + rest + (breakBeforeSuffix ? eol : "") };
  }
  const prefix = linePrefix || inferBlockIndent(prevLineText, indentUnit);
  const inline = !/^[ \t]*$/.test(linePrefix);
  return placeBlock(dedentLines(rawLines), prefix, lineSuffix, indentUnit, eol, inline, linePrefix.length);
}

function previousContent(document, line) {
  while (line > 0) {
    const text = document.lineAt(--line).text;
    if (text.trim()) return text;
  }
  return "";
}

function clampRange(vscode, document, text, start, end) {
  const from = Math.max(0, Math.min(start, text.length));
  let to = Math.max(from, Math.min(end, text.length));
  if (to === from && from < text.length) {
    to = Math.min(text.length, from + (text.codePointAt(from) > 0xffff ? 2 : 1));
  }
  return new vscode.Range(document.positionAt(from), document.positionAt(to));
}

function clearDiagnostic(diagnostics, uri) {
  if (diagnostics.has(uri)) diagnostics.delete(uri);
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const loneSurrogate = /\p{Surrogate}/u;

function runWasm(wasm, op, source) {
  const input = encoder.encode(source);
  const len = input.length;
  const ptr = len === 0 ? 0 : wasm.delin_alloc(len);
  try {
    if (len) new Uint8Array(wasm.memory.buffer, ptr, len).set(input);
    const status = wasm.delin_run(op, ptr, len);
    const outLen = wasm.delin_output_len();
    const output = outLen === 0 ? "" : decoder.decode(new Uint8Array(wasm.memory.buffer, wasm.delin_output_ptr(), outLen));
    return { status, output };
  } finally {
    if (len) wasm.delin_free(ptr, len);
  }
}

function diagnoseDocument(vscode, wasm, diagnostics, document) {
  const text = document.getText();
  const match = loneSurrogate.exec(text);
  let err;
  if (match) {
    err = { kind: "UnexpectedChar", reason: "unpaired surrogate", offset: match.index, endOffset: match.index + 1 };
  } else {
    const { status, output } = runWasm(wasm, 4, text);
    if (status === 0) return clearDiagnostic(diagnostics, document.uri);
    err = JSON.parse(output);
  }
  const range = clampRange(vscode, document, text, err.offset, err.endOffset);
  const diagnostic = new vscode.Diagnostic(range, err.reason, vscode.DiagnosticSeverity.Error);
  diagnostic.source = "delin";
  diagnostic.code = err.kind;
  if (err.previous) {
    const previous = clampRange(vscode, document, text, err.previous.offset, err.previous.endOffset);
    diagnostic.relatedInformation = [
      new vscode.DiagnosticRelatedInformation(new vscode.Location(document.uri, previous), "previous definition here"),
    ];
  }
  diagnostics.set(document.uri, [diagnostic]);
}

function formatDocumentEdits(vscode, wasm, document) {
  const text = document.getText();
  if (loneSurrogate.test(text)) return [];
  const { status, output } = runWasm(wasm, 0, text);
  if (status !== 0) return [];
  let formatted = output;
  if (document.eol === vscode.EndOfLine.CRLF) formatted = formatted.replace(/\n/g, "\r\n");
  if (formatted === text) return [];
  const range = new vscode.Range(document.positionAt(0), document.positionAt(text.length));
  return [vscode.TextEdit.replace(range, formatted)];
}

async function activate(context, vscode = require("vscode")) {
  let disposed = false;
  context.subscriptions.push(
    vscode.commands.registerCommand("delin.toggleBlockString", () => editBlocks(false)),
    vscode.commands.registerCommand("delin.pasteAsBlockString", () => editBlocks(true)),
    { dispose() { disposed = true; } },
  );

  const bytes = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(context.extensionUri, "delin_wasm.wasm"));
  const { instance } = await WebAssembly.instantiate(bytes);
  if (disposed) return;
  const wasm = instance.exports;
  const diagnostics = vscode.languages.createDiagnosticCollection("delin");
  const pending = new Map();

  function cancel(document) {
    const key = document.uri.toString();
    clearTimeout(pending.get(key));
    pending.delete(key);
  }

  function validate(document, debounce = false) {
    cancel(document);
    if (document.languageId !== "delin") {
      clearDiagnostic(diagnostics, document.uri);
    } else if (debounce) {
      const key = document.uri.toString();
      pending.set(key, setTimeout(() => {
        pending.delete(key);
        diagnoseDocument(vscode, wasm, diagnostics, document);
      }, 150));
    } else {
      diagnoseDocument(vscode, wasm, diagnostics, document);
    }
  }

  async function editBlocks(paste) {
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.document.languageId !== "delin") return;
    const clipboardText = paste ? await vscode.env.clipboard.readText() : "";
    if (paste && !clipboardText) return;

    const { document, options } = editor;
    const eol = document.eol === vscode.EndOfLine.CRLF ? "\r\n" : "\n";
    const indentUnit = options.insertSpaces === false ? "\t" : " ".repeat(Number(options.tabSize) || 2);
    const edits = [];
    const selections = [...editor.selections].sort((a, b) => a.start.compareTo(b.start));
    for (const selection of selections) {
      const { start, end } = selection;
      if (paste || (!selection.isEmpty && start.line === end.line)) {
        const linePrefix = document.lineAt(start.line).text.slice(0, start.character);
        const endLine = document.lineAt(end.line).text;
        const lineSuffix = endLine.slice(end.character);
        const input = { linePrefix, lineSuffix, indentUnit, eol };
        const result = paste
          ? buildPasteBlockEdit({
            ...input, clipboardText, prevLineText: linePrefix ? "" : previousContent(document, start.line),
            breakBeforeSuffix: start.line !== end.line && lineSuffix.length > 0 &&
              (end.character === 0 || !blockLine.test(endLine.slice(0, end.character))),
          })
          : convertQuotedStringToBlock({ ...input, text: document.getText(selection) });
        if (paste || result.matched) {
          if (!result.ok) return vscode.window.showWarningMessage(result.reason);
          const range = new vscode.Range(start.line, start.character - result.trimPrefixChars,
            end.line, end.character + result.trimSuffixChars);
          const last = edits.at(-1);
          if (last?.whole && last.range.end.line >= start.line) continue;
          // Adjacent selections can both trim the same whitespace.
          if (last && range.start.isBefore(last.range.end)) {
            last.range = last.range.union(range);
            last.text += result.text;
          } else {
            edits.push({ range, text: result.text });
          }
          continue;
        }
      }

      const lastLine = end.line > start.line && end.character === 0 ? end.line - 1 : end.line;
      let range = new vscode.Range(start.line, 0, lastLine, document.lineAt(lastLine).text.length);
      // A whole-line toggle subsumes any selections already on that line.
      while (edits.length && edits.at(-1).range.end.line >= start.line) {
        range = range.union(edits.pop().range);
      }
      edits.push({ range, whole: true });
    }

    for (const edit of edits) {
      if (!edit.whole) continue;
      const result = toggleBlockLines(document.getText(edit.range).split(eol));
      if (!result.ok) return vscode.window.showWarningMessage(result.reason);
      edit.text = result.lines.join(eol);
    }
    return editor.edit(builder => {
      for (const { range, text } of edits) builder.replace(range, text);
    });
  }

  context.subscriptions.push(
    diagnostics,
    { dispose() {
      for (const timer of pending.values()) clearTimeout(timer);
      pending.clear();
    } },
    vscode.workspace.onDidOpenTextDocument(document => validate(document)),
    vscode.workspace.onDidChangeTextDocument(({ document }) => validate(document, true)),
    vscode.workspace.onDidSaveTextDocument(document => validate(document)),
    vscode.workspace.onDidCloseTextDocument(document => {
      cancel(document);
      clearDiagnostic(diagnostics, document.uri);
    }),
    vscode.languages.registerDocumentFormattingEditProvider("delin", {
      provideDocumentFormattingEdits: document => formatDocumentEdits(vscode, wasm, document),
    }),
  );

  for (const document of vscode.workspace.textDocuments) {
    if (document.languageId === "delin") validate(document);
  }
}

function deactivate() {}

module.exports = {
  activate, deactivate, hasForbiddenBlockChar, normalizeNewlines, commonIndent, dedentLines,
  formatBlockLines, toggleBlockLines, convertQuotedStringToBlock, inferBlockIndent, buildPasteBlockEdit,
};
