# Delin Website and Live WebAssembly Playground

Static website, format comparison showcases, syntax highlighting anatomy, and browser-based WebAssembly playground for **Delin** (`.dln`).

## Build

From the repository root, build the `delin-wasm` target (`wasm32-unknown-unknown`) and assemble `website/dist`:

```sh
./website/build.sh
```

The build requires Rust's `wasm32-unknown-unknown` target (`rustup target add wasm32-unknown-unknown`).

## Local Preview

Serve `website/dist` over HTTP so the browser can stream `./delin_wasm.wasm`:

```sh
python3 -m http.server -d website/dist 8080
```

Then open `http://localhost:8080` in a browser.

## Verification

Run the zero-dependency Node test suite after `./website/build.sh` to verify the assembled bundle and `delin_wasm.wasm` exports (`delin_alloc`, `delin_free`, `delin_run`, `delin_output_ptr`, `delin_output_len`):

```sh
node --test website/tests/wasm.test.mjs
```
