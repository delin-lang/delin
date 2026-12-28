# Delin Website and Live WebAssembly Playground

Svelte 5 + Vite static website, 4-column format comparison showcases, interactive syntax highlighting anatomy, and browser-based WebAssembly playground for **Delin** (`.dln`).

## Build

From the repository root, build the `delin-wasm` target (`wasm32-unknown-unknown`), stage static brand assets into `website/public/`, install Vite/Svelte dependencies if `website/node_modules/` is absent, and bundle `website/dist/`:

```sh
./website/build.sh
```

The build requires Rust's `wasm32-unknown-unknown` target (`rustup target add wasm32-unknown-unknown`) and Node.js with `npm`.

## Local Preview

Serve `website/dist` over HTTP so the browser can stream `./delin_wasm.wasm`:

```sh
python3 -m http.server -d website/dist 8080
```

Or run the Vite development server after staging `website/public/` via `./website/build.sh`:

```sh
npm --prefix website run dev
```

Then open `http://localhost:8080` (or the Vite local URL) in a browser.

## Verification

Run the zero-dependency Node test suite after `./website/build.sh` to verify the Vite-bundled `website/dist/` output (`index.html`, `assets/*.js`, `assets/*.css`, `brand/logo-transparent.svg`, `favicon.svg`, `delin_wasm.wasm`), `delin_wasm.wasm` operations (`op = 0..3`, empty input, and error caret diagnostics), showcase semantic parity, and lossless highlighting:

```sh
node --test website/tests/wasm.test.mjs
```
