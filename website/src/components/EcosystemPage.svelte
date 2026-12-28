<script>
  import Layout from "./Layout.svelte"
  import Ecosystem from "./Ecosystem.svelte"

  const commands = [
    "cargo add delin",
    "cargo install delin-cli",
    "pip install delin",
    "npm install delin",
    "code --install-extension delin-lang.vscode-delin",
  ]
  let timer
  let copied = $state("")
  let failed = $state(false)

  async function copy(command) {
    try {
      await navigator.clipboard.writeText(command)
      failed = false
      copied = command
      clearTimeout(timer)
      timer = setTimeout(() => copied = "", 1800)
    } catch {
      failed = true
      copied = ""
    }
  }
</script>

<Layout active="ecosystem">
  <section>
    <h1>Install</h1>
    <div class="card">
      {#each commands as command (command)}
        <button type="button" onclick={() => copy(command)} aria-label="Copy {command}">
          <code>{command}</code>
          <span aria-live="polite">{copied === command ? "Copied" : "Copy"}</span>
        </button>
      {/each}
    </div>
    {#if failed}<p role="alert">Clipboard unavailable. Select the command to copy it.</p>{/if}
  </section>
  <Ecosystem />
</Layout>

<style>
  .card { margin-top: 24px; overflow: hidden; }
  button {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    width: 100%;
    padding: 14px 18px;
    text-align: left;
    outline-offset: -3px;
  }
  button + button { border-top: 1px solid var(--border); }
  button:hover { background: var(--bg-hover); }
  code { overflow-wrap: anywhere; user-select: all; }
  span { color: var(--accent); font-size: 13px; }
  p { margin-top: 12px; color: var(--warn); }
</style>
