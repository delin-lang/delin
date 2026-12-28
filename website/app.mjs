const encoder = new TextEncoder()
const decoder = new TextDecoder()

export function run(wasm, op, source) {
  const bytes = encoder.encode(source)
  const len = bytes.length
  const ptr = len ? wasm.delin_alloc(len) : 0
  try {
    if (len) new Uint8Array(wasm.memory.buffer, ptr, len).set(bytes)
    const status = wasm.delin_run(op, ptr, len)
    const output = new Uint8Array(wasm.memory.buffer, wasm.delin_output_ptr(), wasm.delin_output_len())
    return { status, text: decoder.decode(output), bytes: output.length }
  } finally {
    if (len) wasm.delin_free(ptr, len)
  }
}

const scenarios = [
  {
    name: "AI Agent System Prompt & Tool Schema",
    preset: "AI Agent Prompt & Tool Schema",
    delin: String.raw`$schema: "agent.json"
$defs.search: { type: "string" }
prompt:
  \\## Search
  \\Read "notes" in C:\docs.
cases: [{
  query: "index"
}]`,
    JSON: {
      $schema: "agent.json", $defs: { search: { type: "string" } },
      prompt: '## Search\nRead "notes" in C:\\docs.', cases: [{ query: "index" }],
    },
    YAML: String.raw`$schema: agent.json
$defs:
  search: { type: string }
prompt: |-
  ## Search
  Read "notes" in C:\docs.
cases:
  - query: index`,
    TOML: String.raw`"$schema" = "agent.json"
"$defs".search = { type = "string" }
prompt = '''
## Search
Read "notes" in C:\docs.'''

[[cases]]
query = "index"`,
    notes: {
      JSON: "JSON escapes every embedded quote, backslash and newline. Delin keeps the Markdown and Windows path readable and accepts $schema and $defs as bare keys.",
      YAML: "Outdent the heading under |- and it can become a comment. Delin’s double backslash keeps the heading inside the prompt at any indentation.",
      TOML: "TOML needs quoted dollar keys, a closing ''' and a [[cases]] header. Delin keeps each case in the array next to its fields.",
    },
  },
  {
    name: "Database Table & Materialized View Catalog",
    preset: "DB Table & View Catalog",
    delin: String.raw`tables: [{
  name: "jobs"
  columns: [
    { name: "id", type: "int" },
    {
      name: "on"
      pattern:
        \\^job-\d+$
    }
  ]
}]
materializedView.sql:
  \\SELECT id FROM jobs
  \\WHERE active`,
    JSON: {
      tables: [{ name: "jobs", columns: [{ name: "id", type: "int" }, { name: "on", pattern: "^job-\\d+$" }] }],
      materializedView: { sql: "SELECT id FROM jobs\nWHERE active" },
    },
    YAML: String.raw`tables:
  - name: jobs
    columns:
      - { name: id, type: int }
      - name: "on"
        pattern: '^job-\d+$'
materializedView:
  sql: |-
    SELECT id FROM jobs
    WHERE active`,
    TOML: String.raw`[[tables]]
name = "jobs"

[[tables.columns]]
name = "id"
type = "int"

[[tables.columns]]
name = "on"
pattern = '^job-\d+$'

[materializedView]
sql = '''
SELECT id FROM jobs
WHERE active'''`,
    notes: {
      JSON: "Pretty JSON spreads even the small id column over four lines and encodes SQL line breaks. Delin mixes flat records with raw regex and SQL lines.",
      YAML: "Some YAML loaders read unquoted on as a boolean. Delin requires string delimiters and lets you reindent SQL without changing its content.",
      TOML: "Each [[tables.columns]] repeats the parent path. In Delin, the columns array groups both records under jobs.",
    },
  },
  {
    name: "Cloud & Kubernetes Manifests",
    preset: "K8s Deployment",
    delin: `kind: "Deployment"
spec.template.spec: {
  volumes: [
    { name: "config", configMap: { name: "config" } }
  ]
}`,
    JSON: {
      kind: "Deployment", spec: { template: { spec: {
        volumes: [{ name: "config", configMap: { name: "config" } }],
      } } },
    },
    YAML: `kind: Deployment
spec:
  template:
    spec:
      volumes:
        - name: config
          configMap:
            name: config`,
    TOML: `kind = "Deployment"

[spec.template.spec]
volumes = [
  { name = "config", configMap = { name = "config" } }
]`,
    notes: {
      JSON: "Three wrapper objects push the volume deep into the JSON bracket staircase. Delin folds spec.template.spec into one key.",
      YAML: "Shift volumes left two spaces and it silently attaches to template. Delin’s braces keep the volume inside the pod spec.",
      TOML: "After [spec.template.spec], new keys belong to the pod spec. Delin closes that scope with a brace so root fields can follow.",
    },
  },
  {
    name: "Multi-Layer Gateway Routing (Array<Struct>)",
    preset: "Multi-Layer Gateway Routing",
    delin: `clusters: [{
  name: "edge"
  routes: [{
    path: "/api"
    upstreams: [{
      host: "east"
      weight: 80
    }, {
      host: "west"
      weight: 20
    }]
  }]
}]`,
    JSON: {
      clusters: [{ name: "edge", routes: [{ path: "/api", upstreams: [
        { host: "east", weight: 80 }, { host: "west", weight: 20 },
      ] }] }],
    },
    YAML: `clusters:
  - name: edge
    routes:
      - path: /api
        upstreams:
          - host: east
            weight: 80
          - host: west
            weight: 20`,
    TOML: `[[clusters]]
name = "edge"

[[clusters.routes]]
path = "/api"

[[clusters.routes.upstreams]]
host = "east"
weight = 80

[[clusters.routes.upstreams]]
host = "west"
weight = 20`,
    notes: {
      JSON: "With two-space pretty printing, host starts 12 spaces in. Hugged [{ ... }, { ... }] delimiters halve the indentation in Delin.",
      YAML: "The indentation of each dash decides which list gets a new item. Delin’s }, { separates upstream peers inside explicit array bounds.",
      TOML: "Each [[clusters.routes.upstreams]] attaches to the latest route in the latest cluster. Delin shows that ownership directly through nesting.",
    },
  },
]

const scopes = {
  key: ["support.type.property-name", "A bare key names a field in the current object."],
  meta: ["support.type.property-name.meta", "Dollar-prefixed schema keys are ordinary data keys."],
  quoted: ["support.type.property-name.quoted", "A dot inside quotes belongs to the key itself."],
  dot: ["punctuation.accessor.dot", "An unquoted dot opens a nested object along a folded path."],
  prefix: ["punctuation.definition.string.block", "Two backslashes start a raw line after optional indentation."],
  raw: ["string.unquoted.block", "Every character after the prefix is literal, including backslashes."],
  string: ["string.quoted.double", "Double-quoted strings use JSON escape rules."],
  escape: ["constant.character.escape", "An escape encodes a character, here a line feed."],
  comment: ["comment.line.number-sign", "A comment runs to the end of the line."],
  integer: ["constant.numeric.integer", "An exact signed 128-bit integer."],
  float: ["constant.numeric.float", "A fraction or exponent denotes a finite 64-bit float."],
  boolean: ["constant.language.boolean", "A lowercase true or false is a boolean."],
  null: ["constant.language.null", "The null literal represents a null value."],
  illegal: ["invalid.illegal.block-string", "A raw line cannot start after a colon on the same line."],
}

const get = id => document.getElementById(id)

function inspect(button) {
  get("tokens").querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed", "false")
  button.setAttribute("aria-pressed", "true")
  const [scope, meaning] = scopes[button.className]
  get("token").textContent = button.textContent
  get("scope").textContent = scope + ".delin"
  get("meaning").textContent = meaning
}

function highlight(target, source, language = "Delin") {
  const interactive = target.id === "tokens"
  const fragment = document.createDocumentFragment()
  function append(text, kind) {
    if (!kind) {
      fragment.append(text)
      return
    }
    const node = document.createElement(interactive ? "button" : "span")
    node.className = kind
    node.textContent = text
    if (interactive) {
      node.setAttribute("aria-pressed", "false")
      for (const event of ["mouseenter", "focus", "click"]) {
        node.addEventListener(event, () => inspect(node))
      }
    }
    fragment.append(node)
  }

  const pattern = /"(?:[^"\\]|\\.)*"|'''[\s\S]*?'''|'[^'\n]*'|\|-(?:\n  [^\n]*)+|\\\\.*|#.*|[A-Za-z_$][\w$-]*|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|\.|\s+|./g
  for (const match of source.matchAll(pattern)) {
    const word = match[0]
    const end = match.index + word.length
    if (word.startsWith("\\\\")) {
      const start = source.lastIndexOf("\n", match.index) + 1
      if (source.slice(start, match.index).trim()) append(word, "illegal")
      else {
        append("\\\\", "prefix")
        append(word.slice(2), "raw")
      }
    } else if (word.startsWith("|-")) append(word, "raw")
    else if (word.startsWith("#")) append(word, "comment")
    else if (word === ".") append(word, "dot")
    else if (/^[\w$"]/.test(word) && /^[ \t]*[:=.]/.test(source.slice(end))) {
      append(word, word.startsWith('"') ? "quoted" : word.startsWith("$") ? "meta" : "key")
    } else if (word.startsWith('"')) {
      for (const part of word.match(/\\(?:u[\da-fA-F]{4}|.)|[^\\]+/g)) {
        append(part, part.startsWith("\\") ? "escape" : "string")
      }
    } else if (/^-?\d/.test(word)) append(word, /[.Ee]/.test(word) ? "float" : "integer")
    else if (word === "true" || word === "false") append(word, "boolean")
    else if (word === "null") append(word, "null")
    else if (language === "YAML" || language === "TOML") append(word, /^[\w']/.test(word) ? "string" : null)
    else append(word)
  }
  target.replaceChildren(fragment)
}

function selectButton(group, index) {
  Array.from(group.children).forEach((button, i) => button.setAttribute("aria-pressed", i === index))
}

function showcases() {
  const scenario = get("scenario")
  const formats = get("formats")
  let format = "JSON"
  function compare() {
    const item = scenarios[scenario.selectedIndex]
    get("other").textContent = format
    highlight(get("delin"), item.delin)
    highlight(get("comparison"), format === "JSON" ? JSON.stringify(item.JSON, null, 2) : item[format], format)
    get("note").textContent = item.notes[format]
  }
  scenarios.forEach(item => scenario.add(new Option(item.name)))
  scenario.onchange = compare
  Array.from(formats.children).forEach((button, index) => {
    button.onclick = () => {
      selectButton(formats, index)
      format = button.textContent
      compare()
    }
  })
  formats.firstElementChild.click()
}

async function playground() {
  const preset = get("preset")
  const input = get("input")
  const lines = get("lines")
  const operations = get("operations")
  const output = get("output")
  const copy = get("copy")
  const status = get("status")
  const error = get("error")
  let wasm
  let op
  let resetCopy

  function update() {
    const count = input.value.split("\n").length
    lines.textContent = Array.from({ length: count }, (_, i) => i + 1).join("\n")
    lines.scrollTop = input.scrollTop
    if (!wasm) return
    clearTimeout(resetCopy)
    copy.textContent = "Copy Output"
    copy.disabled = true
    output.replaceChildren()
    try {
      const result = run(wasm, op, input.value)
      status.textContent = `WASM · ${result.status ? "Error" : "Ready"} · ${result.bytes} output bytes`
      error.hidden = result.status === 0
      error.textContent = result.status ? result.text : ""
      if (!result.status) {
        highlight(output, result.text, op === 1 || op === 2 ? "JSON" : "Delin")
        copy.disabled = false
      }
    } catch (cause) {
      status.textContent = "WASM execution failed"
      error.hidden = false
      error.textContent = cause.message
    }
  }

  function choose(index) {
    op = index
    selectButton(operations, op)
    update()
  }
  Array.from(operations.children).forEach((button, i) => button.onclick = () => choose(i))
  const presets = [
    ...scenarios,
    { preset: "Raw JSON to Delin", delin: '{"service":"orders","ports":[80,443]}', op: 3 },
    { preset: "Lexical Conflict Error Demo", delin: "a.b: 1\na: { c: 2 }" },
  ]
  presets.forEach(item => preset.add(new Option(item.preset)))
  preset.onchange = () => {
    const item = presets[preset.selectedIndex]
    input.value = item.delin
    input.scrollTop = input.scrollLeft = 0
    choose(item.op ?? 0)
  }
  input.oninput = update
  input.onscroll = () => lines.scrollTop = input.scrollTop
  input.onkeydown = event => {
    if (event.key !== "Tab" || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return
    event.preventDefault()
    input.setRangeText("  ", input.selectionStart, input.selectionEnd, "end")
    update()
  }
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(output.textContent)
      copy.textContent = "Copied"
    } catch {
      copy.textContent = "Copy failed"
    }
    clearTimeout(resetCopy)
    resetCopy = setTimeout(() => copy.textContent = "Copy Output", 1800)
  }
  preset.onchange()
  try {
    const response = await fetch("./delin_wasm.wasm")
    if (!response.ok) throw new Error("HTTP " + response.status)
    const { instance } = await WebAssembly.instantiate(await response.arrayBuffer())
    wasm = instance.exports
    update()
  } catch (cause) {
    status.textContent = "WASM unavailable · " + cause.message
  }
}

function theme() {
  const root = document.documentElement
  const toggle = get("theme")
  function apply(value) {
    root.dataset.theme = value
    toggle.textContent = value === "dark" ? "☀ Light" : "☾ Dark"
  }
  try {
    if (localStorage.getItem("theme") === "light") apply("light")
  } catch {
    // Storage may be unavailable in private browsing.
  }
  toggle.onclick = () => {
    apply(root.dataset.theme === "dark" ? "light" : "dark")
    try {
      localStorage.setItem("theme", root.dataset.theme)
    } catch {
      // Keep the selected theme for this page.
    }
  }
}

if (typeof document !== "undefined") {
  theme()
  highlight(get("example"), get("example").textContent)
  showcases()
  highlight(get("tokens"), get("tokens").textContent)
  inspect(get("tokens").querySelector(".dot"))
  playground()
}
