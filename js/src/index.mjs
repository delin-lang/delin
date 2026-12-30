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
  const newline = rest.search(/\r\n|\n/);
  const lineEnd = newline < 0 ? source.length : start + newline;
  const pad = source.slice(lineStart, start).replace(/[^\t]/gu, " ");
  const carets = "^".repeat(Math.max(1, width(source.slice(start, Math.min(end, lineEnd)))));
  const column = pad.length + 1;
  const gutter = " ".repeat(String(line).length);
  const displayed = source.slice(lineStart, lineEnd).replace(/\r/g, " ");
  const text = ` at ${line}:${column}\n${line} | ${displayed}\n${gutter} | ${pad}${carets}`;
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
  constructor(source, strict, intMode, floatMode) {
    this.intMode = intMode;
    this.floatMode = floatMode;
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

  lineText() {
    const start = this.pos;
    while (this.pos < this.source.length) {
      const c = this.source[this.pos];
      if (c === "\n" || this.source.startsWith("\r\n", this.pos)) break;
      if ((c < " " && c !== "\t") || c === "\x7f") this.control(this.pos);
      this.pos++;
    }
    return this.text(start);
  }

  block() {
    const lines = [this.lineText()];
    while (this.pos < this.source.length) {
      let next = this.pos + (this.source.startsWith("\r\n", this.pos) ? 2 : 1);
      while (this.source[next] === " " || this.source[next] === "\t"
        || (this.source[next] === "\r" && this.source[next + 1] !== "\n")) next++;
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
      if (Number.isFinite(value)) return this.floatMode === "decimal" ? new Decimal(value) : value;
    } else if (raw.length <= (raw[0] === "-" ? 40 : 39)) {
      // Limit conversion to at most 39 digits plus a sign, even for huge invalid inputs.
      const value = BigInt(raw);
      if (inRange(value)) {
        if (this.intMode === "bigint") return value;
        const n = Number(value);
        return this.intMode === "number" || Number.isSafeInteger(n) ? n : value;
      }
    }
    this.fail("NumberOutOfRange", "number out of range", start);
  }

  next() {
    const s = this.source;
    let lastContent = this.pos === 0 ? 0 : this.line;
    while (this.pos < s.length) {
      const c = s[this.pos];
      if (c === "\n" || s.startsWith("\r\n", this.pos)) {
        this.pos += c === "\n" ? 1 : 2;
        this.line++;
      } else if (c === " " || c === "\t" || c === "\r") {
        this.pos++;
      } else if (c === "#" && !this.strict) {
        this.pos++;
        lastContent = this.line;
        this.lineText();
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

class Parser {
  constructor(source, strict, options = {}) {
    if (options === null || typeof options !== "object" || Array.isArray(options)) throw new TypeError("invalid options");
    const { intMode = "safe", floatMode = "number", objectMode = "object" } = options;
    if (!["safe", "bigint", "number"].includes(intMode)) throw new TypeError("invalid intMode");
    if (!["number", "decimal"].includes(floatMode)) throw new TypeError("invalid floatMode");
    if (!["object", "map"].includes(objectMode)) throw new TypeError("invalid objectMode");
    this.map = objectMode === "map";
    this.lexer = new Lexer(source, strict, intMode, floatMode);
    this.strict = strict;
    this.token = this.lexer.next();
  }

  object() {
    return this.map ? new Map() : Object.create(null);
  }

  take() {
    const token = this.token;
    this.endLine = token.endLine;
    this.token = this.lexer.next();
    return token;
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

  parse() {
    if (!this.strict && this.token.kind === "eof") return this.object();
    const first = this.take();
    if (!this.strict && (first.kind === "bare" || first.kind === "quoted")) {
      if (this.token.kind === ":" || (this.token.kind === "." && first.end === this.token.start)) {
        return this.container("eof", 1, first);
      }
      if (first.kind === "bare" && !literals.has(first.value)) this.expected("expected '.' or ':' after key");
    }
    const value = this.value(first, 0);
    if (this.token.kind !== "eof") this.expected("expected end of document");
    return value;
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

  insertPath(scope, object, path, value, isObject) {
    for (const [i, key] of path.entries()) {
      const name = key.value;
      const prior = scope.get(name);
      const prefix = i < path.length - 1;
      const kind = prefix ? "implicit" : isObject ? "explicit" : "leaf";
      if (prior) {
        if (prefix && prior.kind === "implicit") {
          scope = prior.scope;
          object = prior.object;
          continue;
        }
        const quoted = JSON.stringify(name);
        const source = this.lexer.source;
        if (this.strict || kind === prior.kind) {
          throw new DelinError("DuplicateKey", `duplicate key ${quoted}`, source, key, prior.key);
        }
        if (kind !== "leaf" && prior.kind !== "leaf") {
          throw new DelinError("ReopenedExplicitObject", `cannot reopen explicit object at key ${quoted}`, source, key, prior.key);
        }
        throw new DelinError("PathConflict", `path conflict at key ${quoted}`, source, key, prior.key);
      }
      const child = prefix ? this.object() : value;
      if (this.map) object.set(name, child);
      else object[name] = child;
      if (!prefix) {
        scope.set(name, { key, kind });
        return;
      }
      const nested = new Map();
      scope.set(name, { key, kind, scope: nested, object: child });
      scope = nested;
      object = child;
    }
  }

  container(close, depth, initial) {
    const object = close !== "]";
    const result = object ? this.object() : [];
    const scope = object ? new Map() : null;
    while (initial || this.token.kind !== close) {
      const first = initial ?? this.take();
      initial = undefined;
      if (object) {
        const path = this.path(first, depth);
        const token = this.take();
        const value = this.value(token, depth + path.length - 1);
        this.insertPath(scope, result, path, value, token.kind === "{");
      } else {
        result.push(this.value(first, depth));
      }

      const line = this.endLine;
      if (this.token.kind === ",") {
        this.take();
        if (this.strict && this.token.kind === close) this.expected("unexpected trailing comma");
      } else if (this.token.kind !== close) {
        if (!object) this.expected("expected ',' or ']' after array element");
        if (this.strict || this.token.line === line) this.expected("expected ',' or a line break between members");
      }
    }
    if (close !== "eof") this.take();
    return result;
  }
}

export function parse(input, options) {
  return new Parser(input, false, options).parse();
}

export function fromJson(jsonInput, options) {
  return new Parser(jsonInput, true, options).parse();
}

function checkString(text) {
  if (typeof text !== "string") throw new TypeError("map key must be a string");
  if (surrogate.test(text)) throw new TypeError("unpaired surrogate");
  return text;
}

// Return scalar text or validate the container before descending into it.
function scalar(value, depth) {
  if (value === null || typeof value === "boolean") return String(value);
  if (typeof value === "string") return JSON.stringify(checkString(value));
  if (typeof value === "bigint") {
    if (!inRange(value)) throw new RangeError("number out of range");
    return String(value);
  }
  if (typeof value === "number") return Number.isSafeInteger(value) ? String(value) : new Decimal(value).toString();
  if (value instanceof Decimal) return value.toString();
  if (typeof value !== "object") throw new TypeError("unsupported Delin value");
  if (depth >= MAX_DEPTH) throw new RangeError(DEPTH_ERROR);
  if (!Array.isArray(value) && !(value instanceof Map) && ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    throw new TypeError("expected a plain object or Map");
  }
}

function entries(value) {
  return value instanceof Map ? value : Object.entries(value);
}

function renderJson(value, pretty) {
  function render(value, depth, indent) {
    const text = scalar(value, depth);
    if (text !== undefined) return text;
    const next = pretty ? indent + "  " : "";
    const array = Array.isArray(value);
    const parts = [];
    if (array) {
      for (const child of value) parts.push(render(child, depth + 1, next));
    } else {
      for (const [key, child] of entries(value)) {
        parts.push(JSON.stringify(checkString(key)) + (pretty ? ": " : ":") + render(child, depth + 1, next));
      }
    }
    if (!parts.length) return array ? "[]" : "{}";
    const body = pretty ? "\n" + next + parts.join(",\n" + next) + "\n" + indent : parts.join(",");
    return array ? "[" + body + "]" : "{" + body + "}";
  }
  return render(value, 0, "");
}

export function toJson(value) {
  return renderJson(value, false);
}

export function toJsonPretty(value) {
  return renderJson(value, true);
}

function renderKey(key) {
  return bareKey.test(checkString(key)) ? key : JSON.stringify(key);
}

function isBlock(value) {
  return typeof value === "string" && value.includes("\n") && !/[\x00-\x08\x0b-\x1f\x7f]/.test(value);
}

function blockLines(text, indent) {
  const prefix = indent + "\\\\";
  return prefix + checkString(text).split("\n").join("\n" + prefix);
}

function leaf(value, depth) {
  if (isBlock(value)) return;
  const text = scalar(value, depth);
  if (text !== undefined) return text;
  if (Array.isArray(value)) {
    if (!value.length) return "[]";
  } else if (value instanceof Map ? !value.size : !Object.keys(value).length) {
    return "{}";
  }
}

// Arrays admit leaves only. Objects also admit flat arrays and one nested object level.
function inline(value, depth, prefix, allowObject = true) {
  const text = leaf(value, depth);
  if (text !== undefined || isBlock(value)) return text;
  const array = Array.isArray(value);
  const parts = [];
  if (array) {
    for (const child of value) {
      const part = leaf(child, depth + 1);
      if (part === undefined) return;
      parts.push(part);
    }
  } else {
    for (const [key, child] of entries(value)) {
      const part = allowObject || Array.isArray(child) ? inline(child, depth + 1, 0, false) : leaf(child, depth + 1);
      if (part === undefined) return;
      parts.push(renderKey(key) + ": " + part);
    }
  }
  const body = parts.join(", ");
  const line = array ? "[" + body + "]" : "{ " + body + " }";
  if (prefix + width(line) <= MAX_INLINE_WIDTH) return line;
}

function renderEntries(value, depth, indent) {
  const parts = [];
  for (const [key, child] of entries(value)) {
    const head = indent + renderKey(key) + ":";
    if (isBlock(child)) parts.push(head, "\n", blockLines(child, indent + "  "), "\n");
    else parts.push(head, " ", renderNode(child, depth + 1, indent, width(head) + 1), "\n");
  }
  return parts.join("");
}

function renderNode(value, depth, indent, prefix = indent.length) {
  const line = inline(value, depth, prefix);
  if (line !== undefined) return line;
  const next = indent + "  ";
  if (!Array.isArray(value)) return "{\n" + renderEntries(value, depth, next) + indent + "}";

  // Measure each object at the indentation it would have with separate brackets.
  let hug = true;
  for (const child of value) {
    if (child === null || typeof child !== "object" || Array.isArray(child)
      || inline(child, depth + 1, next.length) !== undefined) {
      hug = false;
      break;
    }
  }
  if (hug) {
    const bodies = value.map(child => renderEntries(child, depth + 1, next) + indent);
    return "[{\n" + bodies.join("}, {\n") + "}]";
  }

  const parts = ["[\n"];
  for (const [i, child] of value.entries()) {
    if (isBlock(child)) {
      parts.push(blockLines(child, next));
      if (i + 1 < value.length) parts.push("\n", next, ",");
    } else {
      parts.push(next, renderNode(child, depth + 1, next), ",");
    }
    parts.push("\n");
  }
  parts.push(indent, "]");
  return parts.join("");
}

function renderCompact(value, depth, afterKey = false) {
  const prefix = afterKey ? ":" : "";
  const text = scalar(value, depth);
  if (text !== undefined) return prefix + text;
  const parts = [];
  if (Array.isArray(value)) {
    for (const child of value) parts.push(renderCompact(child, depth + 1));
    return prefix + "[" + parts.join(",") + "]";
  }
  for (const [key, child] of entries(value)) {
    parts.push(renderKey(key) + renderCompact(child, depth + 1, true));
  }
  if (afterKey && parts.length === 1) return "." + parts[0];
  if (depth === 0 && parts.length) return parts.join(",");
  return prefix + "{" + parts.join(",") + "}";
}

export function stringify(value, options) {
  if (options?.compact === true) return renderCompact(value, 0);
  if (isBlock(value)) return blockLines(value, "") + "\n";
  if (!Array.isArray(value)) {
    const text = scalar(value, 0);
    if (text !== undefined) return text + "\n";
    return renderEntries(value, 0, "") || "{}\n";
  }
  return renderNode(value, 0, "") + "\n";
}
