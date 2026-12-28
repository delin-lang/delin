import { execFileSync } from "node:child_process"
import { readFileSync, readdirSync, statSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { defineConfig } from "vite"
import { svelte } from "@sveltejs/vite-plugin-svelte"

const websiteDir = fileURLToPath(new URL("./", import.meta.url))
const rootDir = fileURLToPath(new URL("../", import.meta.url))
const brandDir = path.resolve(rootDir, "brand")
const specPath = path.resolve(rootDir, "spec/delin.abnf")
const wasmPath = path.resolve(rootDir, "rust/target/wasm32-unknown-unknown/release/delin_wasm.wasm")
const faviconPath = path.resolve(brandDir, "favicon.svg")

function assetPath(url) {
  if (url === "/delin.abnf") return specPath
  if (url === "/delin_wasm.wasm") return wasmPath
  if (url === "/favicon.svg") return faviconPath
  if (!url.startsWith("/brand/")) return

  const name = url.slice("/brand/".length)
  if (!name.endsWith(".svg") || name.includes("/") || name.includes("\\") || name.includes("..") || name.includes("\0")) return
  const file = path.resolve(brandDir, name)
  if (file.startsWith(brandDir + path.sep)) return file
}

function delinAssets() {
  return {
    name: "delin-assets",
    resolveId(id) {
      if (id === "virtual:delin-spec") return "\0virtual:delin-spec"
    },
    load(id) {
      if (id !== "\0virtual:delin-spec") return
      this.addWatchFile(specPath)
      return `export default ${JSON.stringify(readFileSync(specPath, "utf8"))}`
    },
    buildStart() {
      execFileSync("cargo", [
        "build", "--manifest-path", path.resolve(rootDir, "rust/Cargo.toml"),
        "-p", "delin-wasm", "--target", "wasm32-unknown-unknown", "--release",
      ], { stdio: "inherit" })
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.method !== "GET" && req.method !== "HEAD") return next()
        const file = assetPath(req.url.split("?", 1)[0])
        if (!file || !statSync(file, { throwIfNoEntry: false })?.isFile()) return next()
        let contentType = "image/svg+xml; charset=utf-8"
        if (file === wasmPath) contentType = "application/wasm"
        if (file === specPath) contentType = "text/plain; charset=utf-8"
        res.setHeader("Content-Type", contentType)
        res.end(req.method === "HEAD" ? undefined : readFileSync(file))
      })
    },
    generateBundle() {
      const emit = (fileName, file) => {
        this.emitFile({ type: "asset", fileName, source: readFileSync(file) })
      }
      emit("delin_wasm.wasm", wasmPath)
      emit("delin.abnf", specPath)
      emit("favicon.svg", faviconPath)
      for (const entry of readdirSync(brandDir, { withFileTypes: true })) {
        if (entry.isFile() && entry.name.endsWith(".svg")) {
          emit(`brand/${entry.name}`, path.join(brandDir, entry.name))
        }
      }
    },
  }
}

export default defineConfig({
  plugins: [svelte(), delinAssets()],
  base: "./",
  build: {
    rollupOptions: {
      input: {
        index: path.resolve(websiteDir, "index.html"),
        compare: path.resolve(websiteDir, "compare.html"),
        playground: path.resolve(websiteDir, "playground.html"),
        spec: path.resolve(websiteDir, "spec.html"),
        ecosystem: path.resolve(websiteDir, "ecosystem.html"),
      },
    },
  },
})
