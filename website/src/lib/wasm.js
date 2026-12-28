const encoder = new TextEncoder()
const decoder = new TextDecoder()

export function run(wasm, op, source) {
  const input = encoder.encode(source)
  const len = input.length
  const ptr = len ? wasm.delin_alloc(len) : 0
  try {
    if (len) new Uint8Array(wasm.memory.buffer, ptr, len).set(input)
    const status = wasm.delin_run(op, ptr, len)
    const output = new Uint8Array(wasm.memory.buffer, wasm.delin_output_ptr(), wasm.delin_output_len())
    return { status, text: decoder.decode(output), bytes: output.length }
  } finally {
    if (len) wasm.delin_free(ptr, len)
  }
}

export async function loadWasm(url = "./delin_wasm.wasm") {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Failed to load ${url} (HTTP ${response.status})`)
  const { instance } = await WebAssembly.instantiate(await response.arrayBuffer())
  return instance.exports
}
