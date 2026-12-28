<script>
  import Navbar, { githubUrl, links } from "./Navbar.svelte"

  let { active, children } = $props()
</script>

<div class="container">
  <Navbar {active} />
  <main>
    {@render children()}
  </main>
  <footer>
    <span>Delin · .dln</span>
    {#each links as link (link.href)}
      <a href={link.href}>{link.label}</a>
    {/each}
    <a href={githubUrl}>GitHub ↗</a>
  </footer>
</div>

<style>
  main :global(section) {
    padding: 36px 0;
    scroll-margin-top: 86px;
  }

  main :global(h2) { margin-bottom: 20px; }

  main :global(pre.code) {
    background: var(--bg-code);
    padding: 16px;
    overflow: auto;
    border-radius: 0 0 11px 11px;
  }

  main :global(.card-header code) {
    color: var(--text-secondary);
    background: var(--bg-hover);
    padding: 2px 9px;
    border-radius: 20px;
    font: 12px var(--mono);
  }

  main :global(.badge) {
    padding: 2px 8px;
    border-radius: 5px;
    background: var(--bg-hover);
  }

  main :global(.badge.delin) {
    background: var(--accent-soft);
    color: var(--accent);
  }

  main :global(.tabs) {
    display: flex;
    gap: 6px;
    overflow-x: auto;
    padding: 5px;
    margin: -5px -5px 12px;
    white-space: nowrap;
  }

  main :global(.tab) {
    color: var(--text-secondary);
    border: 1px solid var(--border);
    border-radius: 20px;
    padding: 6px 13px;
    font-size: 13px;
    font-weight: 600;
  }

  main :global(.tab:hover) { background: var(--bg-hover); }

  main :global(.tab:is([aria-selected="true"], [aria-pressed="true"])) {
    color: var(--accent);
    border-color: var(--accent-border);
    background: var(--accent-soft);
  }

  .container { display: flex; flex-direction: column; min-height: 100vh; }
  main { flex: 1; }

  footer {
    display: flex;
    flex-wrap: wrap;
    gap: 10px 20px;
    border-top: 1px solid var(--border);
    color: var(--text-muted);
    font-size: 13px;
    padding: 24px 0;
  }

  span { margin-right: auto; }
  a { color: inherit; text-decoration: none; }
  a:hover { color: var(--accent); }
  @media (max-width: 620px) {
    span { width: 100%; }
  }
</style>
