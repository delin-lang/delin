<script>
  const resources = [
    ["Specification", "spec/delin.abnf"],
    ["Conformance Suite", "conformance/"],
    ["Rust Library", "rust/delin"],
    ["Command-Line Tool", "rust/delin-cli"],
    ["Python", "python/"],
    ["JavaScript / TypeScript", "js/"],
    ["VS Code Extension", "editors/vscode"],
    ["Brand Kit", "brand/"],
  ]
</script>

<section id="ecosystem">
  <h2>Ecosystem</h2>
  <div>
    {#each resources as [title, path] (path)}
      <a class="card" href="https://github.com/delin-lang/delin/{path.endsWith('.abnf') ? 'blob' : 'tree'}/main/{path}">
        <strong>{title}</strong>
        <code>{path}{path === "rust/delin-cli" ? " · delin" : ""}</code>
      </a>
    {/each}
  </div>
</section>

<style>
  div { display: grid; gap: 14px; }
  a {
    padding: 18px 20px;
    text-decoration: none;
    color: var(--text-primary);
    font-size: 16px;
  }
  a::before { content: "↗"; float: right; color: var(--accent); }
  a:hover { background: var(--bg-hover); border-color: var(--accent-border); }
  code { display: block; margin-top: 6px; font-size: 13px; color: var(--text-muted); }
  @media (min-width: 600px) {
    div { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  @media (min-width: 1080px) {
    div { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  }
</style>
