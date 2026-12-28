export const SCENARIOS = [
  {
    id: "agent",
    title: "AI Agent Prompt & Schema",
    presetLabel: "Agent prompt",
    filename: "agent",
    delin: String.raw`$schema: "agent.json"
name: "researcher"
temperature: 0.2
prompt:
  \\# Evidence
  \\Cite each source by title.
  \\Return "unknown" for missing facts.
tools: [{
  name: "search"
  strict: true
  input: {
    type: "object"
    properties.query.type: "string"
    required: ["query"]
  }
}]`,
    json: String.raw`{
  "$schema": "agent.json",
  "name": "researcher",
  "temperature": 0.2,
  "prompt": "# Evidence\nCite each source by title.\nReturn \"unknown\" for missing facts.",
  "tools": [
    {
      "name": "search",
      "strict": true,
      "input": {
        "type": "object",
        "properties": {
          "query": {
            "type": "string"
          }
        },
        "required": [
          "query"
        ]
      }
    }
  ]
}`,
    yaml: `$schema: agent.json
name: researcher
temperature: 0.2
prompt: |-
  # Evidence
  Cite each source by title.
  Return "unknown" for missing facts.
tools:
  - name: search
    strict: true
    input:
      type: object
      properties:
        query:
          type: string
      required: [query]`,
    toml: `"$schema" = "agent.json"
name = "researcher"
temperature = 0.2
prompt = '''
# Evidence
Cite each source by title.
Return "unknown" for missing facts.'''

[[tools]]
name = "search"
strict = true

[tools.input]
type = "object"
properties.query.type = "string"
required = ["query"]`,
    annotations: {
      delin: "The prompt keeps its heading and quotes verbatim. A dotted path declares the query type in one line.",
      json: "The prompt needs escaped line breaks and quotes around “unknown”.",
      yaml: "The minus in |- strips the final newline. Indentation keeps the heading inside the prompt.",
      toml: "The $schema key needs quotes, and [tools.input] refers back to the latest tool.",
    },
  },
  {
    id: "catalog",
    title: "Database Catalog & SQL",
    presetLabel: "SQL catalog",
    filename: "catalog",
    delin: String.raw`database: "shop"
tables.orders: {
  primaryKey: "id"
  columns: [{
    name: "id"
    type: "bigint"
  }, {
    name: "total"
    type: "decimal"
  }]
}
views.large_orders.sql:
  \\SELECT id, total
  \\FROM orders
  \\WHERE total >= 500
views.large_orders.materialized: false`,
    json: String.raw`{
  "database": "shop",
  "tables": {
    "orders": {
      "primaryKey": "id",
      "columns": [
        {
          "name": "id",
          "type": "bigint"
        },
        {
          "name": "total",
          "type": "decimal"
        }
      ]
    }
  },
  "views": {
    "large_orders": {
      "sql": "SELECT id, total\nFROM orders\nWHERE total >= 500",
      "materialized": false
    }
  }
}`,
    yaml: `database: shop
tables:
  orders:
    primaryKey: id
    columns:
      - name: id
        type: bigint
      - name: total
        type: decimal
views:
  large_orders:
    sql: |-
      SELECT id, total
      FROM orders
      WHERE total >= 500
    materialized: false`,
    toml: `database = "shop"

[tables.orders]
primaryKey = "id"

[[tables.orders.columns]]
name = "id"
type = "bigint"

[[tables.orders.columns]]
name = "total"
type = "decimal"

[views.large_orders]
sql = """
SELECT id, total
FROM orders
WHERE total >= 500"""
materialized = false`,
    annotations: {
      delin: "The view path leads straight to the SQL. Each query line starts with an explicit block prefix.",
      json: "Escaped newlines put all three SQL clauses on one source line.",
      yaml: "The indentation of materialized determines whether it ends the query or becomes SQL text.",
      toml: "Each column repeats the full tables.orders.columns header.",
    },
  },
  {
    id: "deployment",
    title: "Kubernetes & Cloud Manifest",
    presetLabel: "Kubernetes deployment",
    filename: "deployment",
    delin: `apiVersion: "apps/v1"
kind: "Deployment"
metadata.name: "api"
spec: {
  replicas: 3
  selector.matchLabels.app: "api"
  template: {
    metadata.labels.app: "api"
    spec.containers: [{
      name: "api"
      image: "registry.example/api:1.4.2"
      ports: [{ containerPort: 8080 }]
      resources.requests.cpu: "250m"
    }]
  }
}`,
    json: `{
  "apiVersion": "apps/v1",
  "kind": "Deployment",
  "metadata": {
    "name": "api"
  },
  "spec": {
    "replicas": 3,
    "selector": {
      "matchLabels": {
        "app": "api"
      }
    },
    "template": {
      "metadata": {
        "labels": {
          "app": "api"
        }
      },
      "spec": {
        "containers": [
          {
            "name": "api",
            "image": "registry.example/api:1.4.2",
            "ports": [
              {
                "containerPort": 8080
              }
            ],
            "resources": {
              "requests": {
                "cpu": "250m"
              }
            }
          }
        ]
      }
    }
  }
}`,
    yaml: `apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
spec:
  replicas: 3
  selector:
    matchLabels:
      app: api
  template:
    metadata:
      labels:
        app: api
    spec:
      containers:
        - name: api
          image: registry.example/api:1.4.2
          ports:
            - containerPort: 8080
          resources:
            requests:
              cpu: 250m`,
    toml: `apiVersion = "apps/v1"
kind = "Deployment"
metadata.name = "api"

[spec]
replicas = 3
selector.matchLabels.app = "api"
template.metadata.labels.app = "api"

[[spec.template.spec.containers]]
name = "api"
image = "registry.example/api:1.4.2"
ports = [{ containerPort = 8080 }]
resources.requests.cpu = "250m"`,
    annotations: {
      delin: "Dotted paths keep the selector and pod labels close together. Braces mark the container boundary.",
      json: "The CPU request alone opens two nested objects inside the container.",
      yaml: "The CPU request is indented 20 spaces beneath the deployment root.",
      toml: "The container header must start at spec even after the [spec] header.",
    },
  },
  {
    id: "gateway",
    title: "Multi-Layer Gateway Routing",
    presetLabel: "Gateway routing",
    filename: "gateway",
    delin: `gateway.name: "edge"
gateway.tls.enabled: true
gateway.routes: [{
  match.host: "api.example.org"
  match.path: "/orders"
  upstream: {
    service: "orders"
    port: 8080
  }
  retry.attempts: 3
}, {
  match.host: "api.example.org"
  match.path: "/events"
  upstream.service: "stream"
  upstream.port: 9090
  retry.attempts: 1
}]`,
    json: `{
  "gateway": {
    "name": "edge",
    "tls": {
      "enabled": true
    },
    "routes": [
      {
        "match": {
          "host": "api.example.org",
          "path": "/orders"
        },
        "upstream": {
          "service": "orders",
          "port": 8080
        },
        "retry": {
          "attempts": 3
        }
      },
      {
        "match": {
          "host": "api.example.org",
          "path": "/events"
        },
        "upstream": {
          "service": "stream",
          "port": 9090
        },
        "retry": {
          "attempts": 1
        }
      }
    ]
  }
}`,
    yaml: `gateway:
  name: edge
  tls:
    enabled: true
  routes:
    - match:
        host: api.example.org
        path: /orders
      upstream:
        service: orders
        port: 8080
      retry:
        attempts: 3
    - match:
        host: api.example.org
        path: /events
      upstream:
        service: stream
        port: 9090
      retry:
        attempts: 1`,
    toml: `[gateway]
name = "edge"
tls.enabled = true

[[gateway.routes]]
match.host = "api.example.org"
match.path = "/orders"
upstream.service = "orders"
upstream.port = 8080
retry.attempts = 3

[[gateway.routes]]
match.host = "api.example.org"
match.path = "/events"
upstream.service = "stream"
upstream.port = 9090
retry.attempts = 1`,
    annotations: {
      delin: "Each route has its own braces. The two upstream definitions show equivalent nested and dotted forms.",
      json: "Both routes need separate match, upstream and retry objects with quoted keys.",
      yaml: "The indentation of retry decides whether it belongs to the route or its upstream.",
      toml: "Each [[gateway.routes]] header changes which route receives the following retry policy.",
    },
  },
]

export const FEATURE_MATRIX = {
  columns: ["Capability", "Delin (.dln)", "JSON", "JSONC / JSON5", "YAML", "TOML"],
  rows: [
    ["Line comments", "#", "No", "//", "#", "#"],
    ["Bare keys", "Yes", "No", "JSON5 only", "Yes", "Yes"],
    ["Dotted paths", "Yes", "No", "No", "No", "Yes"],
    ["Literal multiline text", "Line prefixes", "No", "No", "Block scalars", "Triple quotes"],
    ["Null value", "Yes", "Yes", "Yes", "Yes", "No"],
    ["Root arrays", "Yes", "Yes", "Yes", "Yes", "No"],
  ],
}

export const ANATOMY_SNIPPET = String.raw`# Response settings
$schema: "agent.json"
model."v1.beta": {
  label: "Line\nTwo"
  retries: 3
  temperature: 0.25
  enabled: true
  fallback: null
}
prompt:
  \\Keep # and "quotes" intact.
bad: \\mid-line`

export const ANATOMY_SCOPES = {
  key: {
    scope: "support.type.property-name.delin",
    role: "Bare key",
    description: "Names an object member without quotes.",
  },
  meta: {
    scope: "support.type.property-name.meta.delin",
    role: "Metadata key",
    description: "A leading $ distinguishes keys such as $schema.",
  },
  quoted: {
    scope: "support.type.property-name.quoted.delin",
    role: "Quoted key",
    description: "Quotes keep a dot inside a single key.",
  },
  dot: {
    scope: "punctuation.accessor.dot.delin",
    role: "Path separator",
    description: "Separates nested key segments.",
  },
  prefix: {
    scope: "punctuation.definition.string.block.delin",
    role: "Block prefix",
    description: "Two backslashes start a literal line after indentation.",
  },
  raw: {
    scope: "string.unquoted.block.delin",
    role: "Block text",
    description: "Everything after the prefix is literal, including #.",
  },
  string: {
    scope: "string.quoted.double.delin",
    role: "String",
    description: "Double quotes delimit a string value.",
  },
  escape: {
    scope: "constant.character.escape.delin",
    role: "Escape",
    description: "Encodes a character inside a quoted key or value.",
  },
  comment: {
    scope: "comment.line.number-sign.delin",
    role: "Comment",
    description: "A # starts a comment through the end of the line.",
  },
  integer: {
    scope: "constant.numeric.integer.delin",
    role: "Integer",
    description: "Stores a signed 128-bit whole number.",
  },
  float: {
    scope: "constant.numeric.float.delin",
    role: "Float",
    description: "A fraction or exponent marks a floating-point number.",
  },
  boolean: {
    scope: "constant.language.boolean.delin",
    role: "Boolean",
    description: "The unquoted literals true and false represent truth values.",
  },
  null: {
    scope: "constant.language.null.delin",
    role: "Null",
    description: "The literal null represents an explicit empty value.",
  },
  illegal: {
    scope: "invalid.illegal.block-string.delin",
    role: "Misplaced block",
    description: "A block prefix must begin its own line.",
  },
  punct: {
    scope: "punctuation.separator.dictionary.key-value.delin",
    role: "Key separator",
    description: "A colon separates a key path from its value.",
  },
}

const PUNCT_SCOPES = {
  "{": {
    scope: "punctuation.definition.dictionary.begin.delin",
    role: "Object start",
    description: "An opening brace begins an object.",
  },
  "}": {
    scope: "punctuation.definition.dictionary.end.delin",
    role: "Object end",
    description: "A closing brace ends an object.",
  },
  "[": {
    scope: "punctuation.definition.array.begin.delin",
    role: "Array start",
    description: "An opening bracket begins an array.",
  },
  "]": {
    scope: "punctuation.definition.array.end.delin",
    role: "Array end",
    description: "A closing bracket ends an array.",
  },
  ",": {
    scope: "punctuation.separator.delimiter.delin",
    role: "Item separator",
    description: "A comma separates object members or array elements.",
  },
  ":": ANATOMY_SCOPES.punct,
}

export function inspectScope(token) {
  if (!token?.kind) return undefined
  if (!token.text.trim()) return undefined
  if (token.kind === "punct") {
    return Object.hasOwn(PUNCT_SCOPES, token.text) ? PUNCT_SCOPES[token.text] : undefined
  }
  return Object.hasOwn(ANATOMY_SCOPES, token.kind) ? ANATOMY_SCOPES[token.kind] : undefined
}

export const PLAYGROUND_PRESETS = [
  ...SCENARIOS.map(({ presetLabel, delin }) => ({ label: presetLabel, source: delin, op: 0 })),
  { label: "Strict JSON → .dln", source: SCENARIOS[0].json, op: 3 },
  { label: "Conflict Error Demo", source: "a.b: 1\na: { c: 2 }", op: 0 },
]
