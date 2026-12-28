#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cargo build --manifest-path "$ROOT/rust/Cargo.toml" -p delin-wasm --target wasm32-unknown-unknown --release

PUBLIC="$ROOT/website/public"
rm -rf "$PUBLIC/brand"
mkdir -p "$PUBLIC/brand"
cp "$ROOT/brand/"*.svg "$PUBLIC/brand/"
cp "$ROOT/brand/logo-transparent.svg" "$PUBLIC/favicon.svg"
cp "$ROOT/rust/target/wasm32-unknown-unknown/release/delin_wasm.wasm" "$PUBLIC/delin_wasm.wasm"

if [ ! -d "$ROOT/website/node_modules" ]; then
  npm --prefix "$ROOT/website" ci
fi
npm --prefix "$ROOT/website" run build
