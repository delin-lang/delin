<script>
  import { tokenizeDelin } from "../lib/highlight.js"

  const example = tokenizeDelin(String.raw`# service configuration
name: "gateway"
server.port: 8080
server.tls: { enabled: true }

health: {
  path: "/ready"
  timeout: 1.5
}
message:
  \\Send "ping" to check the service.
  \\Expect "pong" in reply.`)
  let copied = $state("")
  let failed = $state(false)

  async function copy(command) {
    try {
      await navigator.clipboard.writeText(command)
      failed = false
      copied = command
    } catch {
      failed = true
      copied = ""
    }
  }

  $effect(() => {
    if (!copied) return
    const timer = setTimeout(() => copied = "", 1800)
    return () => clearTimeout(timer)
  })
</script>

<section>
  <div>
    <span class="eyebrow">Pure static data · RFC 8259 superset</span>
    <h1>Static data. <span>Explicit scope.</span></h1>
    <p>Write JSON-compatible configuration with comments, dotted paths and literal text blocks. Braces make every scope visible.</p>
    <div class="actions">
      <a href="#playground">Open Playground</a>
      <a href="#showcases">Compare Formats</a>
    </div>
    <div class="commands">
      {#each ["cargo add delin", "cargo install delin-cli"] as command (command)}
        <button type="button" onclick={() => copy(command)} aria-label="Copy {command}">
          <code>{command}</code>
          {#if copied === command}
            <span>Copied</span>
          {:else}
            <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true">
              <rect x="5" y="5" width="9" height="9" rx="1.5" />
              <path d="M11 3V2H2v9h1" />
            </svg>
          {/if}
        </button>
      {/each}
    </div>
    {#if failed}<p role="alert">Clipboard unavailable. Select the command to copy it.</p>{/if}
  </div>
  <div class="card">
    <div class="card-header">
      <span class="badge delin">Delin</span>
      <code>service.dln</code>
    </div>
    <pre class="code">{#each example as token}<span class={token.kind && "tok-" + token.kind}>{token.text}</span>{/each}</pre>
  </div>
</section>

<style>
  section {
    display: grid;
    align-items: center;
    gap: clamp(28px, 5vw, 80px);
    grid-template-columns: minmax(0, 1fr);
  }
  @media (min-width: 900px) {
    section { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  .eyebrow {
    display: inline-block;
    font-size: 12px;
    font-weight: 600;
    padding: 5px 12px;
    border-radius: 20px;
    background: var(--accent-soft);
    border: 1px solid var(--accent-border);
  }
  h1 { margin: 18px 0 12px; }
  h1 span, .eyebrow, button span { color: var(--accent); }
  h1 span { white-space: nowrap; }
  p { max-width: 54ch; font-size: 16px; }
  .actions, .commands { display: flex; flex-wrap: wrap; gap: 10px; }
  .actions { margin: 22px 0 14px; }
  a, button {
    text-decoration: none;
    border-radius: 8px;
    border: 1px solid var(--border);
    background: var(--bg-surface);
    color: var(--text-primary);
  }
  a { padding: 10px 14px; font-weight: 600; }
  a:first-child { background: var(--accent); color: var(--bg-page); }
  button {
    display: flex;
    gap: 10px;
    align-items: center;
    padding: 7px 10px;
    color: var(--text-secondary);
    font-size: 12px;
  }
  button:hover, a:not(:first-child):hover { border-color: var(--accent); background: var(--bg-hover); }
  a:first-child:hover { border-color: var(--accent); filter: brightness(1.1); }
  .card { border-color: var(--accent-border); }
</style>
