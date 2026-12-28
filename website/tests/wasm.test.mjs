import assert from "node:assert/strict"
import { readFile, stat } from "node:fs/promises"
import test from "node:test"

const dist = new URL("../dist/", import.meta.url)

test("the distribution contains the page and local assets", async () => {
  for (const path of [
    "index.html", "style.css", "app.mjs", "favicon.svg", "delin_wasm.wasm",
    "brand/mark-dark.svg", "brand/mark-light.svg",
  ]) {
    const file = await stat(new URL(path, dist))
    assert.ok(file.isFile() && file.size > 0, path)
  }
})

test("the playground uses the bundled WebAssembly module", async t => {
  const { run } = await import(new URL("app.mjs", dist))
  const { instance } = await WebAssembly.instantiate(await readFile(new URL("delin_wasm.wasm", dist)))
  const execute = (op, source) => run(instance.exports, op, source)
  const source = 'name:"東京"\nserver.port:8080'
  const value = { name: "東京", server: { port: 8080 } }

  await t.test("format UTF-8 input canonically", () => {
    const result = execute(0, source)
    assert.equal(result.status, 0)
    assert.equal(result.text, 'name: "東京"\nserver.port: 8080\n')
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

  await t.test("only strict JSON rejects empty input", () => {
    for (const op of [0, 1, 2]) assert.equal(execute(op, "").status, 0)
    assert.equal(execute(3, "").status, 1)
  })

  await t.test("report conflict and syntax locations with carets", () => {
    for (const [input, location] of [["a.b: 1\na: { c: 2 }", /2:\d+/], ["a: [1 2]", /1:\d+/]]) {
      const result = execute(0, input)
      assert.equal(result.status, 1)
      assert.match(result.text, location)
      assert.match(result.text, /\^/)
    }
  })
})
