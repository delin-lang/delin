export const MAX_DEPTH = 128;
const MAX_INLINE_WIDTH = 80;
const I128_LIMIT = 1n << 127n;
const DEPTH_ERROR = `maximum nesting depth of ${MAX_DEPTH} exceeded`;

function inRange(n) {
  return n >= -I128_LIMIT && n < I128_LIMIT;
}

export class Decimal {
  constructor(value) {
    if (!Number.isFinite(value)) throw new RangeError("non-finite floating-point value");
    this.value = value;
    Object.freeze(this);
  }

  toString() {
    const v = this.value;
    if (v === 0) return "0.0";
    const exponential = Math.abs(v) >= 1e16 || Math.abs(v) < 1e-4;
    if (!exponential && Number.isInteger(v)) return `${v}.0`;

    // At a tie between shortest representations Rust rounds up in magnitude.
    // Reapply that precision, keeping the shortest text if only it round-trips.
    const shortest = exponential ? v.toExponential() : String(v);
    const fraction = shortest.split("e")[0].split(".")[1];
    if (fraction && /[02468]$/.test(fraction)) {
      const rounded = exponential ? v.toExponential(fraction.length) : v.toFixed(fraction.length);
      if (Number(rounded) === v) return rounded.replace("e+", "e");
    }
    return shortest.replace("e+", "e");
  }
}

function width(text) {
  return [...text].length;
}

function snippet(source, { start, end, line }) {
  const before = source.slice(0, start);
  const lineStart = before.lastIndexOf("\n") + 1;
  const rest = source.slice(start);
  const newline = rest.search(/\r?\n/);
  const lineEnd = newline < 0 ? source.length : start + newline;
  const pad = source.slice(lineStart, start).replace(/[^\t]/gu, " ");
  const carets = "^".repeat(Math.max(1, width(source.slice(start, Math.min(end, lineEnd)))));
  const column = pad.length + 1;
  const gutter = " ".repeat(String(line).length);
  const text = ` at ${line}:${column}\n${line} | ${source.slice(lineStart, lineEnd).replaceAll("\r", " ")}\n${gutter} | ${pad}${carets}`;
  return { column, text };
}

export class DelinError extends SyntaxError {
  constructor(kind, message, source, span, previous) {
    const { column, text } = snippet(source, span);
    const prior = previous && snippet(source, previous);
    const note = prior ? "\nnote: previous definition here" + prior.text : "";
    super(message + text + note);
    this.name = "DelinError";
    this.kind = kind;
    this.reason = message;
    this.line = span.line;
    this.column = column;
    this.offset = span.start;
    this.endOffset = span.end;
    if (prior) {
      this.previous = { line: previous.line, column: prior.column, offset: previous.start, endOffset: previous.end };
    }
  }
}

const escapes = { '"': '"', "\\": "\\", "/": "/", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" };
const literals = new Map([["true", true], ["false", false], ["null", null]]);
const bareKey = /^[a-zA-Z_$][a-zA-Z0-9_$-]*$/;
const numberLiteral = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
const surrogate = /[\ud800-\udfff]/u;

class Lexer {
  constructor(source, strict) {
    if (typeof source !== "string") throw new TypeError("expected a string");
    this.source = source;
    this.strict = strict;
    this.pos = 0;
    this.line = 1;
  }

  fail(kind, message, start, end = this.pos) {
    throw new DelinError(kind, message, this.source, { start, end, line: this.line });
  }

  control(pos) {
    const code = this.source.charCodeAt(pos).toString(16).toUpperCase().padStart(4, "0");
    this.fail("ControlChar", `unescaped control character U+${code}`, pos, pos + 1);
  }

  // Reject lone UTF-16 units in raw text, independently of escaped surrogate pairs.
  text(start) {
    const part = this.source.slice(start, this.pos);
    const bad = part.search(surrogate);
    if (bad >= 0) this.fail("UnexpectedChar", "unpaired surrogate", start + bad, start + bad + 1);
    return part;
  }

  lineText(comment = false) {
    const start = this.pos;
    while (this.pos < this.source.length) {
      const c = this.source[this.pos];
      if (c === "\n" || this.source.startsWith("\r\n", this.pos)) break;
      const control = c < " " && c !== "\t" && !(comment && c === "\r");
      if (control || c === "\x7f") this.control(this.pos);
      this.pos++;
    }
    return this.text(start);
  }

  block() {
    const lines = [this.lineText()];
    while (this.pos < this.source.length) {
      let next = this.pos + (this.source.startsWith("\r\n", this.pos) ? 2 : 1);
      while (this.source[next] === " " || this.source[next] === "\t" || this.source[next] === "\r") next++;
      if (!this.source.startsWith("\\\\", next)) break;
      this.pos = next + 2;
      this.line++;
      lines.push(this.lineText());
    }
    return lines.join("\n");
  }

  invalidEscape(start) {
    let end = this.pos;
    if (end > start && end < this.source.length) {
      const high = this.source.charCodeAt(end - 1);
      const low = this.source.charCodeAt(end);
      if (high >= 0xd800 && high <= 0xdbff && low >= 0xdc00 && low <= 0xdfff) end++;
    }
    const seq = this.source.slice(start, end).replace(/[\r\n]/g, " ");
    this.fail("InvalidEscape", `invalid escape sequence: ${seq}`, start, end);
  }

  hexQuad(start) {
    const digits = this.pos;
    for (let i = 0; i < 4; i++) {
      if (this.pos === this.source.length || this.source[this.pos] === '"') this.invalidEscape(start);
      if (!/[0-9a-fA-F]/.test(this.source[this.pos++])) this.invalidEscape(start);
    }
    return parseInt(this.source.slice(digits, this.pos), 16);
  }

  quoted(start) {
    const parts = [];
    let chunk = this.pos;
    while (this.pos < this.source.length) {
      const c = this.source[this.pos];
      if (c < " ") this.control(this.pos);
      if (c !== "\\" && c !== '"') {
        this.pos++;
        continue;
      }
      parts.push(this.text(chunk));
      const slash = this.pos++;
      if (c === '"') return parts.join("");
      if (this.pos === this.source.length) break;
      const escape = this.source[this.pos++];
      if (escape !== "u") {
        if (!Object.hasOwn(escapes, escape)) this.invalidEscape(slash);
        parts.push(escapes[escape]);
      } else {
        const high = this.hexQuad(slash);
        if (high < 0xd800 || high > 0xdfff) {
          parts.push(String.fromCharCode(high));
        } else {
          if (high >= 0xdc00 || !this.source.startsWith("\\u", this.pos)) this.invalidEscape(slash);
          this.pos += 2;
          const low = this.hexQuad(this.pos - 2);
          if (low < 0xdc00 || low > 0xdfff) this.invalidEscape(slash);
          parts.push(String.fromCharCode(high, low));
        }
      }
      chunk = this.pos;
    }
    this.fail("UnterminatedString", "unterminated string", start);
  }

  number(start) {
    while (this.pos < this.source.length && /[a-zA-Z0-9_$+.-]/.test(this.source[this.pos])) this.pos++;
    const raw = this.source.slice(start, this.pos);
    if (!numberLiteral.test(raw)) this.fail("InvalidNumber", "invalid number", start);
    if (/[.eE]/.test(raw)) {
      const value = Number(raw);
      if (Number.isFinite(value)) return new Decimal(value);
    } else if (raw.length <= (raw[0] === "-" ? 40 : 39)) {
      // Limit conversion to at most 39 digits plus a sign, even for huge invalid inputs.
      const value = BigInt(raw);
      if (inRange(value)) return value;
    }
    this.fail("NumberOutOfRange", "number out of range", start);
  }

  next(trivia) {
    const s = this.source;
    let lastContent = this.pos === 0 ? 0 : this.line;
    while (this.pos < s.length) {
      const c = s[this.pos];
      if (c === "\n" || s.startsWith("\r\n", this.pos)) {
        if (!this.strict && this.line > lastContent) trivia.push(null);
        this.pos += c === "\r" ? 2 : 1;
        this.line++;
      } else if (c === " " || c === "\t" || c === "\r") {
        this.pos++;
      } else if (c === "#" && !this.strict) {
        this.pos++;
        lastContent = this.line;
        trivia.push({ line: this.line, text: "#" + this.lineText(true) });
      } else {
        break;
      }
    }

    const start = this.pos;
    const line = this.line;
    if (start === s.length) return { kind: "eof", start, end: start, line };
    const c = s[this.pos++];
    let kind = c;
    let value;
    if (c === '"') {
      kind = "quoted";
      value = this.quoted(start);
    } else if (/[a-zA-Z_$]/.test(c)) {
      while (this.pos < s.length && /[a-zA-Z0-9_$-]/.test(s[this.pos])) this.pos++;
      kind = "bare";
      value = s.slice(start, this.pos);
    } else if (c === "\\" && s[this.pos] === "\\" && !this.strict) {
      this.pos++;
      if (line === lastContent) this.fail("InvalidBlockString", "block string must start on its own line", start);
      kind = "block";
      value = this.block();
    } else if (/[0-9+-]/.test(c) || (c === "." && (this.strict || /\d/.test(s[this.pos])))) {
      kind = "number";
      value = this.number(start);
    } else if (!"{}[]:,.".includes(c)) {
      const char = String.fromCodePoint(s.codePointAt(start));
      this.fail("UnexpectedChar", `unexpected character '${char}'`, start, start + char.length);
    }
    return { kind, value, start, end: this.pos, line, endLine: this.line };
  }
}

// Syntax items retain the original paths and trivia. The folded entries share
// their values and record each intermediate object at its first occurrence.
function insertPath(source, scope, entries, path, value, strict) {
  for (const [i, key] of path.entries()) {
    const name = key.value;
    const prior = scope.get(name);
    const prefix = i < path.length - 1;
    const kind = prefix ? "implicit" : value?.kind === "object" ? "explicit" : "leaf";
    if (prior && !(prefix && prior.kind === "implicit")) {
      const quoted = JSON.stringify(name);
      if (strict || kind === prior.kind) {
        throw new DelinError("DuplicateKey", `duplicate key ${quoted}`, source, key, prior.key);
      }
      if (kind !== "leaf" && prior.kind !== "leaf") {
        throw new DelinError("ReopenedExplicitObject", `cannot reopen explicit object at key ${quoted}`, source, key, prior.key);
      }
      throw new DelinError("PathConflict", `path conflict at key ${quoted}`, source, key, prior.key);
    }
    if (!prefix) {
      scope.set(name, { key, kind });
      entries.push([name, value]);
      return;
    }
    const child = prior ?? { key, kind, scope: new Map(), entries: [] };
    if (!prior) {
      scope.set(name, child);
      entries.push([name, { kind: "object", entries: child.entries }]);
    }
    scope = child.scope;
    entries = child.entries;
  }
}

class Document {
  constructor(root, implicitRoot, trailing = []) {
    this.root = root;
    this.implicitRoot = implicitRoot;
    this.trailing = trailing;
  }

  toString() {
    return renderDocument(this);
  }
}

class Parser {
  constructor(source, strict) {
    this.lexer = new Lexer(source, strict);
    this.strict = strict;
    this.trivia = [];
    this.token = this.lexer.next(this.trivia);
  }

  take() {
    const token = this.token;
    this.endLine = token.endLine;
    this.token = this.lexer.next(this.trivia);
    return token;
  }

  takeTrivia() {
    const trivia = this.trivia;
    this.trivia = [];
    return trivia;
  }

  comment(line) {
    if (this.trivia[0]?.line === line) return this.trivia.shift().text;
  }

  expected(message, token = this.token) {
    if (token.kind === "eof") {
      throw new DelinError("UnexpectedEof", "unexpected end of input", this.lexer.source, token);
    }
    throw new DelinError("Syntax", message, this.lexer.source, token);
  }

  depthError(token) {
    throw new DelinError("DepthLimitExceeded", DEPTH_ERROR, this.lexer.source, token);
  }

  document() {
    const leading = this.takeTrivia();
    if (!this.strict && this.token.kind === "eof") {
      return new Document({ value: { kind: "object", items: [], entries: [], trailing: [] } }, true, leading);
    }
    const first = this.take();
    if (!this.strict && (first.kind === "bare" || first.kind === "quoted")) {
      if (this.token.kind === ":" || (this.token.kind === "." && first.end === this.token.start)) {
        const value = this.container("eof", 1, { first, leading });
        return new Document({ value }, true, this.trivia);
      }
      if (first.kind === "bare" && !literals.has(first.value)) this.expected("expected '.' or ':' after key");
    }
    const value = this.value(first, 0);
    if (this.token.kind !== "eof") this.expected("expected end of document");
    const comment = this.comment(this.endLine);
    const implicit = this.strict && value?.kind === "object" && value.items.length > 0;
    return new Document({ value, leading, block: first.kind === "block", comment }, implicit, this.trivia);
  }

  value(token, depth) {
    switch (token.kind) {
      case "{":
      case "[":
        if (depth >= MAX_DEPTH) this.depthError(token);
        return this.container(token.kind === "{" ? "}" : "]", depth + 1);
      case "number":
      case "quoted":
      case "block":
        return token.value;
      case "bare":
        if (literals.has(token.value)) return literals.get(token.value);
    }
    this.expected("expected a value", token);
  }

  path(key, depth) {
    const path = [];
    for (;;) {
      if (key.kind !== "quoted" && (this.strict || key.kind !== "bare")) this.expected("expected a key", key);
      path.push(key);
      if (this.strict || this.token.kind !== ".") break;
      if (key.end !== this.token.start) this.expected("expected '.' immediately after key");
      if (depth + path.length > MAX_DEPTH) this.depthError(this.token);
      const dot = this.take();
      if (dot.end !== this.token.start) this.expected("expected a key immediately after '.'");
      key = this.take();
    }
    if (this.token.kind !== ":") this.expected("expected ':' after key path");
    this.take();
    return path;
  }

  container(close, depth, initial) {
    const object = close !== "]";
    const items = [];
    const entries = [];
    const scope = object ? new Map() : null;
    while (initial || this.token.kind !== close) {
      const leading = initial ? initial.leading : this.takeTrivia();
      const first = initial ? initial.first : this.take();
      initial = undefined;
      const path = object ? this.path(first, depth) : null;
      const postColon = object ? this.takeTrivia() : [];
      const token = object ? this.take() : first;
      const value = this.value(token, object ? depth + path.length - 1 : depth);
      if (object) insertPath(this.lexer.source, scope, entries, path, value, this.strict);

      const line = this.endLine;
      if (this.token.kind === ",") {
        this.take();
        if (this.strict && this.token.kind === close) this.expected("unexpected trailing comma");
      } else if (this.token.kind !== close) {
        if (!object) this.expected("expected ',' or ']' after array element");
        if (this.strict || this.token.line === line) this.expected("expected ',' or a line break between members");
      }
      items.push({
        path: path?.map(key => key.value), value, leading, postColon,
        block: token.kind === "block", comment: this.comment(line),
      });
    }
    const trailing = close === "eof" ? [] : this.takeTrivia();
    if (close !== "eof") this.take();
    return object ? { kind: "object", items, entries, trailing } : { kind: "array", items, trailing };
  }
}

export function parseDocument(input) {
  return new Parser(input, false).document();
}

export function fromJson(input) {
  return new Parser(input, true).document();
}

export function parse(input, { intMode = "safe", objectMode = "object" } = {}) {
  if (!["safe", "bigint", "number"].includes(intMode)) throw new TypeError("invalid intMode");
  if (!["object", "map"].includes(objectMode)) throw new TypeError("invalid objectMode");

  function convert(node) {
    if (typeof node === "bigint") {
      if (intMode === "bigint") return node;
      const n = Number(node);
      return intMode === "number" || Number.isSafeInteger(n) ? n : node;
    }
    if (node instanceof Decimal) return node.value;
    if (node?.kind === "array") return node.items.map(item => convert(item.value));
    if (node?.kind !== "object") return node;
    if (objectMode === "map") return new Map(node.entries.map(([k, v]) => [k, convert(v)]));
    const result = Object.create(null);
    for (const [k, v] of node.entries) result[k] = convert(v);
    return result;
  }

  return convert(parseDocument(input).root.value);
}

function asDocument(input) {
  return input instanceof Document ? input : parseDocument(input);
}

function scalar(value) {
  return typeof value === "string" ? JSON.stringify(value) : String(value);
}

function renderJson(input, pretty) {
  function render(node, indent) {
    if (!node?.kind) return scalar(node);
    const object = node.kind === "object";
    const children = object ? node.entries : node.items;
    if (!children.length) return object ? "{}" : "[]";
    const next = pretty ? indent + "  " : "";
    const parts = object
      ? children.map(([k, v]) => JSON.stringify(k) + (pretty ? ": " : ":") + render(v, next))
      : children.map(item => render(item.value, next));
    const body = pretty ? "\n" + next + parts.join(",\n" + next) + "\n" + indent : parts.join(",");
    return object ? "{" + body + "}" : "[" + body + "]";
  }
  return render(asDocument(input).root.value, "");
}

export function toJson(input) {
  return renderJson(input, false);
}

export function toJsonPretty(input) {
  return renderJson(input, true);
}

function renderPath(path) {
  return path.map(key => bareKey.test(key) ? key : JSON.stringify(key)).join(".");
}

function isBlock({ value, block, comment }) {
  return !comment && typeof value === "string" && (block || value.includes("\n"))
    && !/[\x00-\x08\x0b-\x1f\x7f]/.test(value);
}

function blockLines(text, indent) {
  const prefix = indent + "\\\\";
  return prefix + text.split("\n").join("\n" + prefix);
}

function trivia(items, indent) {
  const parts = [];
  for (const [i, item] of items.entries()) {
    if (item) parts.push(indent + item.text.replaceAll("\r", " ") + "\n");
    else if (items[i - 1] !== null) parts.push("\n");
  }
  return parts.join("");
}

function suffix(comment) {
  return comment ? " " + comment.replaceAll("\r", " ") : "";
}

function hasTrivia(item) {
  return item.leading.length || item.comment || item.postColon.length;
}

function leaf(node) {
  if (!node?.kind) return scalar(node);
  if (!node.items.length && !node.trailing.length) return node.kind === "object" ? "{}" : "[]";
}

// Arrays admit leaves only. Objects also admit flat arrays and one nested object level.
function inline(node, prefix, allowObject = true) {
  const simple = leaf(node);
  if (simple !== undefined) return simple;
  if (node.trailing.length) return;
  const object = node.kind === "object";
  const parts = [];
  for (const item of node.items) {
    if (hasTrivia(item) || isBlock(item)) return;
    const child = item.value;
    const nested = object && (child?.kind === "array" || (allowObject && child?.kind === "object"));
    const text = nested ? inline(child, 0, false) : leaf(child);
    if (text === undefined) return;
    parts.push(object ? renderPath(item.path) + ": " + text : text);
  }
  const body = parts.join(", ");
  const line = object ? "{ " + body + " }" : "[" + body + "]";
  if (prefix + width(line) <= MAX_INLINE_WIDTH) return line;
}

function renderEntries(node, indent) {
  const parts = [];
  const next = indent + "  ";
  for (const item of node.items) {
    parts.push(trivia(item.leading, indent));
    const head = indent + renderPath(item.path) + ":";
    const block = isBlock(item);
    if (item.postColon.length || block) {
      const [first, ...rest] = item.postColon;
      parts.push(head, suffix(first?.text), "\n", trivia(first ? rest : item.postColon, next));
      parts.push(block ? blockLines(item.value, next) : next + renderNode(item.value, next));
    } else {
      parts.push(head, " ", renderNode(item.value, indent, width(head) + 1));
    }
    parts.push(suffix(item.comment), "\n");
  }
  parts.push(trivia(node.trailing, indent));
  return parts.join("");
}

function renderNode(node, indent, prefix = indent.length) {
  const line = inline(node, prefix);
  if (line !== undefined) return line;
  const next = indent + "  ";
  if (node.kind === "object") return "{\n" + renderEntries(node, next) + indent + "}";

  // Measure each object at the indentation it would have with separate brackets.
  const hug = !node.trailing.length && node.items.every(item =>
    !hasTrivia(item) && item.value?.kind === "object" && item.value.items.length
      && inline(item.value, next.length) === undefined);
  if (hug) {
    const bodies = node.items.map(item => renderEntries(item.value, next) + indent);
    return "[{\n" + bodies.join("}, {\n") + "}]";
  }

  const parts = ["[\n"];
  for (const [i, item] of node.items.entries()) {
    parts.push(trivia(item.leading, next));
    if (isBlock(item)) {
      parts.push(blockLines(item.value, next));
      if (i + 1 < node.items.length) parts.push("\n", next, ",");
    } else {
      parts.push(next, renderNode(item.value, next), ",", suffix(item.comment));
    }
    parts.push("\n");
  }
  parts.push(trivia(node.trailing, next), indent, "]");
  return parts.join("");
}

function renderDocument({ root, implicitRoot, trailing }) {
  if (implicitRoot) {
    if (!root.value.items.length && !trailing.some(Boolean)) return "";
    return renderEntries(root.value, "") + trivia(trailing, "");
  }
  const body = isBlock(root) ? blockLines(root.value, "") : renderNode(root.value, "") + suffix(root.comment);
  return trivia(root.leading, "") + body + "\n" + trivia(trailing, "");
}

export function format(input) {
  return renderDocument(asDocument(input));
}

export function formatJson(input) {
  return renderDocument(fromJson(input));
}

function checkString(text) {
  if (typeof text !== "string") throw new TypeError("map key must be a string");
  if (surrogate.test(text)) throw new TypeError("unpaired surrogate");
  return text;
}

function fromValue(value, depth) {
  if (value === null || typeof value === "boolean" || value instanceof Decimal) return value;
  if (typeof value === "string") return checkString(value);
  if (typeof value === "bigint") {
    if (!inRange(value)) throw new RangeError("number out of range");
    return value;
  }
  if (typeof value === "number") return Number.isSafeInteger(value) ? BigInt(value) : new Decimal(value);
  if (typeof value !== "object") throw new TypeError("unsupported Delin value");
  if (depth >= MAX_DEPTH) throw new RangeError(DEPTH_ERROR);
  if (Array.isArray(value)) {
    const items = Array.from(value, v => ({ value: fromValue(v, depth + 1), leading: [], postColon: [] }));
    return { kind: "array", items, trailing: [] };
  }
  const map = value instanceof Map;
  if (!map && ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    throw new TypeError("expected a plain object or Map");
  }
  const items = [];
  for (const [key, child] of map ? value : Object.entries(value)) {
    items.push({ path: [checkString(key)], value: fromValue(child, depth + 1), leading: [], postColon: [] });
  }
  return { kind: "object", items, trailing: [] };
}

export function stringify(value) {
  if (value instanceof Document) return renderDocument(value);
  const node = fromValue(value, 0);
  const implicit = node?.kind === "object" && node.items.length > 0;
  return renderDocument(new Document({ value: node, leading: [] }, implicit));
}

export { format as formatStr, stringify as renderValue };
