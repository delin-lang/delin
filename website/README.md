# Delin Website and Live WebAssembly Playground

Svelte 5 + Vite multi-page static website for **Delin**, featuring the engineering Manifesto homepage (`index.html`), 4-column format comparison and interactive syntax anatomy (`compare.html`), browser-based WebAssembly playground (`playground.html`), formal RFC 5234 ABNF specification (`spec.html`), and ecosystem index (`ecosystem.html`).

## Build and Local Preview

[vite.config.js](vite.config.js) embeds an inline `delinAssets()` plugin that compiles `delin-wasm` (`wasm32-unknown-unknown`) via `cargo build`, exposes `spec/delin.abnf` to the Specification page as a virtual module, and serves or emits `delin_wasm.wasm`, `delin.abnf`, `favicon.svg`, and `brand/*.svg` directly without intermediate copies.

Install dependencies from the repository root (requires Rust's `wasm32-unknown-unknown` target via `rustup target add wasm32-unknown-unknown` and Node.js with `npm`):

```sh
npm --prefix website ci
```

Start the Vite development server (`mise run website` is equivalent):

```sh
npm --prefix website run dev
```

Build the self-contained static bundle into `website/dist/`:

```sh
npm --prefix website run build
```

You can also serve `website/dist/` over any static HTTP server after building:

```sh
python3 -m http.server -d website/dist 8080
```

## Verification

Run the zero-dependency Node test suite after building `website/dist/` to verify all five Vite-bundled HTML entrypoints (`index.html`, `compare.html`, `playground.html`, `spec.html`, `ecosystem.html`), their Open Graph / Twitter Card / canonical metadata, static assets (`assets/*.js`, `assets/*.css`, `brand/logo-transparent.svg`, `favicon.svg`, `og-image.png`, `delin.abnf`, `delin_wasm.wasm`), `delin_wasm.wasm` operations (`op = 0..5`, empty input, and error caret diagnostics), showcase semantic parity, and lossless highlighting:

```sh
npm --prefix website test
```
