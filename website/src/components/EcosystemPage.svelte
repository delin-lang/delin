<script>
  import Layout from "./Layout.svelte"

  const resources = [
    ["Rust Library", "crates.io · delin", "https://crates.io/crates/delin"],
    ["Rust Formatter", "crates.io · delin-edit", "https://crates.io/crates/delin-edit"],
    ["Command-Line Tool", "crates.io · delin-cli", "https://crates.io/crates/delin-cli"],
    ["Go", "pkg.go.dev · github.com/delin-lang/delin/go/delin", "https://pkg.go.dev/github.com/delin-lang/delin/go/delin"],
    ["Python", "PyPI · delin", "https://pypi.org/project/delin/"],
    ["JavaScript / TypeScript", "npm · @delin-lang/delin", "https://www.npmjs.com/package/@delin-lang/delin"],
    ["VS Code Extension", "Marketplace · delin-lang.vscode-delin", "https://marketplace.visualstudio.com/items?itemName=delin-lang.vscode-delin"],
    ["Tree-sitter Grammar", "GitHub · editors/tree-sitter/", "https://github.com/delin-lang/delin/tree/main/editors/tree-sitter/"],
    ["Specification", "RFC 5234 ABNF", "./spec.html"],
    ["Conformance Suite", "GitHub · conformance/", "https://github.com/delin-lang/delin/tree/main/conformance/"],
    ["Brand Kit", "GitHub · brand/", "https://github.com/delin-lang/delin/tree/main/brand/"],
  ]
</script>

<Layout active="ecosystem">
  <section>
    <h1>Ecosystem</h1>
    <p>Packages, editor support, specification and conformance tests for Delin.</p>
    <div class="resources">
      {#each resources as [title, destination, href] (href)}
        <a class="card" {href}>
          <strong>{title}<span aria-hidden="true">{href.startsWith("./") ? "→" : "↗"}</span></strong>
          <small>{destination}</small>
        </a>
      {/each}
    </div>
  </section>
</Layout>

<style>
  p { margin: 12px 0 28px; }
  .resources { display: grid; gap: 14px; }
  a {
    padding: 20px;
    text-decoration: none;
    color: var(--text-primary);
  }
  a:hover { background: var(--bg-hover); border-color: var(--accent-border); }
  strong { display: flex; justify-content: space-between; gap: 8px; font-size: 16px; }
  span { color: var(--accent); }
  small { display: block; margin-top: 8px; font-size: 13px; color: var(--text-muted); overflow-wrap: anywhere; }

  @media (min-width: 600px) {
    .resources { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  @media (min-width: 1120px) {
    .resources { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  }
</style>
