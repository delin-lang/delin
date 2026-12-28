<script module>
  export const githubUrl = "https://github.com/delin-lang/delin"
  export const links = [
    { id: "manifesto", label: "Manifesto", href: "./" },
    { id: "compare", label: "Compare", href: "./compare.html" },
    { id: "playground", label: "Playground", href: "./playground.html" },
    { id: "spec", label: "Spec", href: "./spec.html" },
    { id: "ecosystem", label: "Ecosystem", href: "./ecosystem.html" },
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
  <div class="tools">
    <a class="icon-btn" href={githubUrl} aria-label="GitHub repository" title="GitHub">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
      </svg>
    </a>
    <button
      type="button"
      class="icon-btn"
      onclick={toggleTheme}
      aria-label="Switch to {theme === 'dark' ? 'light' : 'dark'} theme"
      title="Switch to {theme === 'dark' ? 'light' : 'dark'} theme"
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        {#if theme === "dark"}
          <path d="M21.5 14A10 10 0 0 1 10 2.5 10 10 0 1 0 21.5 14Z" />
        {:else}
          <circle cx="12" cy="12" r="5" />
          <path stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4L19 5" />
        {/if}
      </svg>
    </button>
  </div>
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
  a:hover { color: var(--accent); }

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

  .tools {
    display: flex;
    align-items: center;
    gap: 4px;
    flex: none;
  }

  .icon-btn {
    width: 34px;
    height: 34px;
    padding: 0;
    border: none;
    border-radius: 50%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: transparent;
    color: var(--text-secondary);
    transition: background-color 140ms ease, color 140ms ease;
  }

  .icon-btn:hover {
    background: var(--bg-hover);
    color: var(--text-primary);
  }

  @media (max-width: 880px) {
    header { flex-wrap: wrap; gap: 5px; padding: 8px 0; }
    nav { order: 1; width: 100%; }
  }
</style>
