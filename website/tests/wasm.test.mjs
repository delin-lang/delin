import assert from "node:assert/strict"
import { readFile, readdir, stat } from "node:fs/promises"
import test from "node:test"
import { highlightTokens, tokenizeDelin } from "#/lib/highlight.js"
import { ANATOMY_SNIPPET, inspectScope, SCENARIOS } from "#/lib/scenarios.js"
import { run } from "#/lib/wasm.js"

const dist = new URL("../dist/", import.meta.url)

test("the distribution contains all pages and local assets", async () => {
  const assets = await readdir(new URL("assets/", dist), { withFileTypes: true })
  for (const extension of [".js", ".css"]) {
    assert.ok(assets.some(asset => asset.isFile() && asset.name.endsWith(extension)), extension)
  }
  for (const path of [
    "index.html", "compare.html", "playground.html", "spec.html", "ecosystem.html",
    "brand/logo-transparent.svg", "favicon.svg", "og-image.png", "delin_wasm.wasm", "delin.abnf",
  ]) {
    const file = await stat(new URL(path, dist))
    assert.ok(file.isFile() && file.size > 0, path)
  }
})

test("all pages include canonical, Open Graph, and Twitter Card metadata", async () => {
  const siteUrl = "https://delin-lang.github.io/delin"
  const imageUrl = `${siteUrl}/og-image.png`
  for (const file of ["index.html", "compare.html", "playground.html", "spec.html", "ecosystem.html"]) {
    const html = await readFile(new URL(file, dist), "utf8")
    const pageUrl = file === "index.html" ? `${siteUrl}/` : `${siteUrl}/${file}`
    assert.match(html, /<meta name="description" content="[^"]+">/, file)
    assert.match(html, /<meta property="og:title" content="[^"]+">/, file)
    assert.match(html, /<meta property="og:description" content="[^"]+">/, file)
    assert.match(html, /<meta name="twitter:title" content="[^"]+">/, file)
    assert.match(html, /<meta name="twitter:description" content="[^"]+">/, file)
    for (const tag of [
      `<link rel="canonical" href="${pageUrl}">`,
      '<meta property="og:type" content="website">',
      '<meta property="og:site_name" content="Delin">',
      `<meta property="og:url" content="${pageUrl}">`,
      `<meta property="og:image" content="${imageUrl}">`,
      '<meta property="og:image:width" content="1200">',
      '<meta property="og:image:height" content="630">',
      '<meta name="twitter:card" content="summary_large_image">',
      `<meta name="twitter:image" content="${imageUrl}">`,
    ]) {
      assert.ok(html.includes(tag), `${file} missing ${tag}`)
    }
  }
})

test("the playground uses the bundled WebAssembly module", async t => {
  const { instance } = await WebAssembly.instantiate(await readFile(new URL("delin_wasm.wasm", dist)))
  const execute = (op, source) => run(instance.exports, op, source)
  const source = 'name:"東京"\nserver.port:8080'
  const value = { name: "東京", server: { port: 8080 } }

  await t.test("format UTF-8 input canonically", () => {
    const result = execute(0, source)
    assert.equal(result.status, 0)
    assert.equal(result.text, 'name: "東京"\nserver.port: 8080\n')
  })

  await t.test("serialize compact Delin", () => {
    const result = execute(5, source)
    assert.equal(result.status, 0)
    assert.equal(result.text, 'name:"東京",server.port:8080\n')
    assert.deepEqual(execute(5, ""), { status: 0, text: "{}\n", bytes: 3 })
  })

  await t.test("emit pretty and compact JSON", () => {
    const pretty = execute(1, source)
    assert.equal(pretty.status, 0)
    assert.deepEqual(JSON.parse(pretty.text), value)
    assert.match(pretty.text.trimEnd(), /\n  "name"/)
    const compact = execute(2, source)
    assert.equal(compact.status, 0)
    assert.equal(compact.text.trimEnd(), JSON.stringify(value))
  })

  await t.test("convert strict JSON to canonical Delin", () => {
    const result = execute(3, '{"port":8080}')
    assert.equal(result.status, 0)
    assert.equal(result.text, "port: 8080\n")
  })

  await t.test("validate input and return compact diagnostics with UTF-16 offsets", () => {
    assert.deepEqual(execute(4, source), { status: 0, text: "", bytes: 0 })

    const syntax = execute(4, '[\r\n"😀" 23]')
    assert.equal(syntax.status, 1)
    assert.equal(syntax.text, JSON.stringify({
      kind: "Syntax", reason: "expected ',' or ']' after array element",
      line: 2, column: 5, offset: 8, endOffset: 10,
    }))

    const duplicate = execute(4, '"😀": 1\n"😀": 2')
    assert.equal(duplicate.status, 1)
    assert.equal(duplicate.text, JSON.stringify({
      kind: "DuplicateKey", reason: 'duplicate key "😀"',
      line: 2, column: 1, offset: 8, endOffset: 12,
      previous: { line: 1, column: 1, offset: 0, endOffset: 4 },
    }))
  })

  await t.test("only strict JSON rejects empty input", () => {
    for (const op of [0, 1, 2]) assert.equal(execute(op, "").status, 0)
    assert.equal(execute(3, "").status, 1)
  })

  await t.test("report conflict and syntax locations with carets", () => {
    for (const [input, location] of [["a.b: 1\na: { c: 2 }", /2:1\b/], ["a: [1 2]", /1:7\b/]]) {
      const result = execute(0, input)
      assert.equal(result.status, 1)
      assert.match(result.text, location)
      assert.match(result.text, /\^/)
    }
  })

  for (const scenario of SCENARIOS) {
    await t.test(scenario.title, () => {
      const result = execute(1, scenario.delin)
      assert.equal(result.status, 0, result.text)
      const expected = JSON.parse(scenario.json)
      assert.deepEqual(JSON.parse(result.text), expected)

      const compact = execute(5, scenario.delin)
      const json = execute(2, scenario.delin)
      assert.equal(compact.status, 0, compact.text)
      assert.equal(json.status, 0, json.text)
      assert.ok(compact.bytes <= json.bytes)
      const roundTrip = execute(2, compact.text)
      assert.equal(roundTrip.status, 0, roundTrip.text)
      assert.deepEqual(JSON.parse(roundTrip.text), expected)
    })
  }
})

test("syntax anatomy exposes scopes only for typed, non-whitespace tokens", () => {
  for (const token of tokenizeDelin(ANATOMY_SNIPPET)) {
    const details = inspectScope(token)
    if (!token.kind || !token.text.trim()) {
      assert.equal(details, undefined)
    } else {
      assert.ok(details, token.text)
      for (const field of ["scope", "role", "description"]) {
        assert.match(details[field], /\S/, token.text)
      }
    }
  }
})

test("highlighting preserves every scenario in all four formats", () => {
  for (const scenario of SCENARIOS) {
    for (const format of ["delin", "json", "yaml", "toml"]) {
      const source = scenario[format]
      const tokens = highlightTokens(source, format)
      assert.equal(tokens.map(token => token.text).join(""), source, scenario.id + " " + format)
    }
  }
})
