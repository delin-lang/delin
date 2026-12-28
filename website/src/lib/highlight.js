const number = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/
const tomlNumber = /^[+-]?(?:0|[1-9](?:_?\d)*)(?:\.\d(?:_?\d)*)?(?:[eE][+-]?\d(?:_?\d)*)?$/

function scalar(text, format) {
  const yaml = format === "yaml"
  const toml = format === "toml"
  if (text === "true" || text === "false") return "boolean"
  if (!toml && text === "null") return "null"
  if (yaml && /^(?:yes|no|on|off|true|false)$/i.test(text)) return "boolean"
  if (yaml && /^(?:null|~)$/i.test(text)) return "null"
  if (yaml && /^[+-]?(?:\d+|0o[0-7]+|0x[\da-fA-F]+)$/.test(text)) return "integer"
  if (yaml && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) return "float"
  if (toml && /^(?:0x[\da-fA-F](?:_?[\da-fA-F])*|0o[0-7](?:_?[0-7])*|0b[01](?:_?[01])*)$/.test(text)) return "integer"
  if (toml && /^[+-]?(?:inf|nan)$/.test(text)) return "float"
  if ((toml ? tomlNumber : number).test(text)) return /[.eE]/.test(text) ? "float" : "integer"
  return yaml ? "string" : null
}

function scan(source, format) {
  const delin = format === "delin"
  const yaml = format === "yaml"
  const toml = format === "toml"
  const json = format === "json"
  const tokens = []
  let blockIndent = null
  let triple = null
  let arrayDepth = 0

  function emit(text, kind = null) {
    if (text) tokens.push({ text, kind })
  }

  for (const line of source.split(/(\r\n?|\n)/)) {
    if (!line) continue
    if (line[0] === "\r" || line[0] === "\n") {
      emit(line, triple ? (triple === "'''" ? "raw" : "string") : null)
      continue
    }
    const end = line.length
    let i = 0
    function take(to, kind) {
      emit(line.slice(i, to), kind)
      i = to
    }

    function spaces() {
      let j = i
      while (line[j] === " " || line[j] === "\t") j++
      take(j)
    }

    function quoted(delimiter, continued = false) {
      const literal = delimiter[0] === "'"
      const kind = delimiter === "'''" ? "raw" : "string"
      let j = i + (continued ? 0 : delimiter.length)
      while (j < end) {
        if (yaml && literal && line.startsWith("''", j)) {
          take(j, kind)
          take(j + 2, "escape")
        } else if (line.startsWith(delimiter, j)) {
          j += delimiter.length
          if (delimiter.length === 3) {
            triple = null
            for (let n = 0; n < 2 && line[j] === delimiter[0]; n++) j++
          }
          take(j, kind)
          return
        } else if (!literal && line[j] === "\\") {
          take(j, kind)
          const pair = line.slice(j, j + 10)
          const escape = pair.match(/^\\(?:["\\/bfnrt]|u[\da-fA-F]{4})/)
            ?? ((toml || yaml) && pair.match(/^\\U[\da-fA-F]{8}/))
          if (escape) take(j + escape[0].length, "escape")
          else take(Math.min(j + 2, end), yaml || (triple && j + 1 === end) ? "escape" : "illegal")
        } else {
          j++
          continue
        }
        j = i
      }
      take(end, kind)
    }

    if (triple) quoted(triple, true)
    else {
      spaces()
      if (blockIndent !== null) {
        if (i > blockIndent || i === end) {
          take(end, "raw")
          continue
        }
        blockIndent = null
      }
      if (delin && line.startsWith("\\\\", i)) {
        take(i + 2, "prefix")
        take(end, "raw")
        continue
      }
      if (toml && !arrayDepth && line[i] === "[") {
        let j = i
        let quote = null
        while (j < end) {
          const c = line[j]
          if (!quote && c === "#") break
          if (quote === '"' && c === "\\") j++
          else if (quote === c) quote = null
          else if (!quote && (c === '"' || c === "'")) quote = c
          j++
        }
        take(i + line.slice(i, j).trimEnd().length, "table")
      }
    }

    let indent = i
    let keyIndent = indent
    // Resolve candidate key segments only when the separator confirms a key.
    let path = []
    let tomlKey = toml && !arrayDepth
    while (i < end) {
      const c = line[i]
      if (c === " " || c === "\t") {
        spaces()
        continue
      }
      if (!json && c === "#") {
        take(end, "comment")
        break
      }
      if (delin && line.startsWith("\\\\", i)) {
        take(end, "illegal")
        break
      }
      if (c === (toml ? "=" : ":")) {
        if (yaml) indent = keyIndent
        for (const [index, stop] of path) {
          const token = tokens[index]
          if (stop) {
            for (let n = index; n < stop; n++) {
              if (tokens[n].kind === "string") tokens[n].kind = json ? "key" : "quoted"
            }
          } else if (token.text === ".") token.kind = "dot"
          else token.kind = !toml && token.text.startsWith("$") ? "meta" : "key"
        }
        tomlKey = false
        path = []
        take(i + 1, "punct")
        continue
      }
      if ("{}[],".includes(c)) {
        if (toml) tomlKey = c === "{" || (c === "," && !arrayDepth)
        if (toml && c === "[") arrayDepth++
        if (toml && c === "]") arrayDepth--
        path = []
        take(i + 1, "punct")
        continue
      }
      if (yaml && c === "-" && (i + 1 === end || /\s/.test(line[i + 1]))) {
        take(i + 1, "punct")
        spaces()
        keyIndent = i
        continue
      }
      if (yaml && (c === "|" || c === ">") && /^[|>][+-]?(?:\s|$)/.test(line.slice(i, i + 3))) {
        blockIndent = indent
        take(i + (/[+-]/.test(line[i + 1]) ? 2 : 1), "prefix")
        continue
      }
      if ((toml || delin) && c === "." && path.length % 2 === 1) {
        path.push([tokens.length])
        take(i + 1)
        continue
      }
      if (path.length % 2 === 1) path = []
      if (c === '"' || ((toml || yaml) && c === "'")) {
        const start = tokens.length
        if (toml && line.startsWith(c.repeat(3), i)) triple = c.repeat(3)
        quoted(triple || c)
        path.push([start, tokens.length])
        continue
      }
      let j = i + 1
      if (yaml) {
        while (j < end && !"{}[],".includes(line[j])) {
          if (line[j] === "#" && /\s/.test(line[j - 1])) break
          if (line[j] === ":" && (j + 1 === end || /[\s,[\]{}]/.test(line[j + 1]))) break
          j++
        }
        while (j > i + 1 && (line[j - 1] === " " || line[j - 1] === "\t")) j--
      } else {
        const bare = tomlKey || (delin && /[A-Za-z_$]/.test(c))
        const chars = bare ? /[A-Za-z0-9_$-]/ : /[A-Za-z0-9_$+.-]/
        while (j < end && chars.test(line[j])) j++
      }
      const text = line.slice(i, j)
      if (yaml || (delin && /^[A-Za-z_$][\w$-]*$/.test(text)) || (toml && /^[\w-]+$/.test(text))) {
        path.push([tokens.length])
      } else path = []
      const inPath = delin && (line[i - 1] === "." || line[j] === ".")
      take(j, inPath ? null : scalar(text, format))
    }
  }
  return tokens
}

export function tokenizeDelin(source) {
  return scan(source, "delin")
}

export function tokenizeJson(source) {
  return scan(source, "json")
}

export function tokenizeYaml(source) {
  return scan(source, "yaml")
}

export function tokenizeToml(source) {
  return scan(source, "toml")
}

export function highlightTokens(source, format) {
  return scan(source, format)
}
