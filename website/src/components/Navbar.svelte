<script module>
  export const links = [
    { id: "manifesto", label: "Manifesto", href: "./" },
    { id: "compare", label: "Compare", href: "./compare.html" },
    { id: "playground", label: "Playground", href: "./playground.html" },
    { id: "spec", label: "Spec", href: "./spec.html" },
    { id: "ecosystem", label: "Ecosystem", href: "./ecosystem.html" },
    { label: "GitHub ↗", href: "https://github.com/delin-lang/delin" },
  ]
</script>

<script>
  let { active } = $props()
  let theme = $state(document.documentElement.dataset.theme)

  function toggleTheme() {
    theme = theme === "dark" ? "light" : "dark"
    document.documentElement.dataset.theme = theme
    try {
      localStorage.setItem("theme", theme)
    } catch {
      // The current page still uses the selected theme when storage is blocked.
    }
  }
</script>

<header>
  <a class="brand" href="./" aria-label="Delin home">
    <img src="./brand/logo-transparent.svg" alt="Delin" width="28" height="28" />
    Delin <code>.dln</code>
  </a>
  <nav aria-label="Main">
    {#each links as link (link.href)}
      <a href={link.href} aria-current={active === link.id ? "page" : undefined}>{link.label}</a>
    {/each}
  </nav>
  <button type="button" onclick={toggleTheme} aria-label="Switch to {theme === 'dark' ? 'light' : 'dark'} theme">
    {theme === "dark" ? "☀" : "☾"}
  </button>
</header>

<style>
  header {
    position: sticky;
    top: 0;
    z-index: 5;
    display: flex;
    align-items: center;
    gap: 22px;
    padding: 13px 0;
    background: var(--bg-page);
    border-bottom: 1px solid var(--border);
  }

  a { text-decoration: none; color: var(--text-secondary); }
  a:hover, button:hover { color: var(--accent); }

  a[aria-current] {
    color: var(--accent);
    text-decoration: underline;
    text-underline-offset: 5px;
    text-decoration-thickness: 2px;
  }

  .brand {
    display: flex;
    align-items: center;
    gap: 9px;
    font-size: 21px;
    font-weight: 700;
    color: var(--text-primary);
    margin-right: auto;
  }

  code {
    font-size: 12px;
    color: var(--accent);
    background: var(--accent-soft);
    padding: 2px 8px;
    border-radius: 20px;
  }

  nav {
    display: flex;
    gap: 20px;
    overflow-x: auto;
    white-space: nowrap;
    font-weight: 500;
    padding: 5px;
  }

  button {
    width: 34px;
    height: 34px;
    border: 1px solid var(--border);
    border-radius: 50%;
    font-size: 20px;
  }

  @media (max-width: 880px) {
    header { flex-wrap: wrap; gap: 5px; padding: 8px 0; }
    nav { order: 1; width: 100%; }
  }
</style>
