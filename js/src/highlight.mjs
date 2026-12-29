const number = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

function scalar(text) {
  if (text === "true" || text === "false") return "boolean";
  if (text === "null") return "null";
  if (number.test(text)) return /[.eE]/.test(text) ? "float" : "integer";
  return null;
}

export function tokenizeDelin(source) {
  const tokens = [];
  let i = 0;
  let lineStart = true;
  // Keep candidate segments and dots unstyled as keys until a colon confirms the path.
  const path = [];

  function take(to, kind = null) {
    if (to > i) tokens.push({ text: source.slice(i, to), kind });
    i = to;
  }

  function onLine(j) {
    return j < source.length && source[j] !== "\n" && !source.startsWith("\r\n", j);
  }

  function quoted() {
    let j = i + 1;
    while (onLine(j)) {
      if (source[j] === '"') {
        take(j + 1, "string");
        return;
      }
      if (source[j] === "\\") {
        take(j, "string");
        const escape = source.slice(j, j + 6).match(/^\\(?:["\\/bfnrt]|u[\da-fA-F]{4})/);
        if (escape) take(j + escape[0].length, "escape");
        else take(onLine(j + 1) ? j + 2 : j + 1, "illegal");
        j = i;
      } else j++;
    }
    take(j, "string");
  }

  while (i < source.length) {
    const c = source[i];
    if (c === "\n" || source.startsWith("\r\n", i)) {
      take(i + (c === "\r" ? 2 : 1));
      lineStart = true;
      path.length = 0;
      continue;
    }
    if (c === " " || c === "\t" || c === "\r") {
      let j = i + 1;
      while (source[j] === " " || source[j] === "\t") j++;
      take(j);
      continue;
    }
    if (c === "#" || source.startsWith("\\\\", i)) {
      if (c !== "#" && lineStart) take(i + 2, "prefix");
      let j = i;
      while (onLine(j)) j++;
      const validBlock = lineStart && !source.slice(i, j).includes("\r");
      take(j, c === "#" ? "comment" : validBlock ? "raw" : "illegal");
      continue;
    }
    lineStart = false;
    if ("{}[],:".includes(c)) {
      if (c === ":") {
        for (const [start, stop] of path) {
          const token = tokens[start];
          if (stop) {
            for (let n = start; n < stop; n++) {
              if (tokens[n].kind === "string") tokens[n].kind = "quoted";
            }
          } else if (token.text === ".") token.kind = "dot";
          else token.kind = token.text.startsWith("$") ? "meta" : "key";
        }
      }
      path.length = 0;
      take(i + 1, "punct");
      continue;
    }
    if (path.length % 2 === 1) {
      if (c === ".") {
        path.push([tokens.length]);
        take(i + 1);
        continue;
      }
      path.length = 0;
    }
    if (c === '"') {
      const start = tokens.length;
      quoted();
      path.push([start, tokens.length]);
      continue;
    }
    const bare = /[A-Za-z_$]/.test(c);
    const chars = bare ? /[A-Za-z0-9_$-]/ : /[A-Za-z0-9_$+.-]/;
    let j = i + 1;
    while (j < source.length && chars.test(source[j])) j++;
    if (bare) path.push([tokens.length]);
    else path.length = 0;
    const inPath = source[i - 1] === "." || source[j] === ".";
    take(j, inPath ? null : scalar(source.slice(i, j)));
  }
  return tokens;
}
