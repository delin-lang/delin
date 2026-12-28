<script>
  import Navbar from "./components/Navbar.svelte"
  import Hero from "./components/Hero.svelte"
  import WhyDelin from "./components/WhyDelin.svelte"
  import Showcases from "./components/Showcases.svelte"
  import SyntaxAnatomy from "./components/SyntaxAnatomy.svelte"
  import Playground from "./components/Playground.svelte"
  import Ecosystem from "./components/Ecosystem.svelte"
</script>

<main class="container">
  <Navbar />
  <Hero />
  <WhyDelin />
  <Showcases />
  <SyntaxAnatomy />
  <Playground />
  <Ecosystem />
  <footer>
    <strong>Delin · .dln</strong>
    <a href="#app">Back to top ↑</a>
  </footer>
</main>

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

  footer {
    display: flex;
    justify-content: space-between;
    border-top: 1px solid var(--border);
    color: var(--text-muted);
    padding: 24px 0;
  }

  a { color: var(--accent); text-decoration: none; }
</style>
