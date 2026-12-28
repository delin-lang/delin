#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cargo build --manifest-path "$ROOT/rust/Cargo.toml" -p delin-wasm --target wasm32-unknown-unknown --release

DIST="$ROOT/website/dist"
mkdir -p "$DIST/brand"
cp "$ROOT/website/"{index.html,style.css,app.mjs} "$DIST/"
cp "$ROOT/brand/"*.svg "$DIST/brand/"
cp "$ROOT/brand/favicon.svg" "$DIST/favicon.svg"
cp "$ROOT/rust/target/wasm32-unknown-unknown/release/delin_wasm.wasm" "$DIST/delin_wasm.wasm"
