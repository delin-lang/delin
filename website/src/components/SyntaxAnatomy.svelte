<script>
  import { tokenizeDelin } from "#website/lib/highlight.js"
  import { ANATOMY_SNIPPET, inspectScope } from "#website/lib/scenarios.js"

  const tokens = tokenizeDelin(ANATOMY_SNIPPET)
  let selected = $state(tokens.findIndex(token => token.kind === "dot"))
  let token = $derived(tokens[selected])
  let details = $derived(inspectScope(token))
</script>

<section id="highlighting">
  <h2>Syntax highlighting</h2>
  <div class="layout">
    <div class="card">
      <div class="card-header">source.delin <span>Explore a token</span></div>
      <pre class="code">{#each tokens as part, index (index)}{#if part.kind && inspectScope(part)}<button
        type="button"
        class="tok-btn tok-{part.kind}"
        aria-pressed={selected === index}
        onmouseenter={() => selected = index}
        onfocus={() => selected = index}
        onclick={() => selected = index}
      >{part.text}</button>{:else}{part.text}{/if}{/each}</pre>
    </div>
    <div class="card" aria-live="polite" aria-atomic="true">
      <div class="card-header">Token inspector</div>
      <div class="details">
        <code class="tok-{token.kind}">{token.text}</code>
        <h3>{details.role}</h3>
        <p>{details.description}</p>
        <span>TextMate scope</span>
        <code>{details.scope}</code>
      </div>
    </div>
  </div>
</section>

<style>
  .layout { display: grid; gap: 16px; grid-template-columns: minmax(0, 1fr); }
  @media (min-width: 720px) {
    .layout { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  .tok-btn {
    white-space: pre;
    border-radius: 4px;
    transition: background 120ms, box-shadow 120ms;
  }
  .tok-btn:is(:hover, :focus-visible, [aria-pressed="true"]) {
    text-decoration: none;
    background: var(--accent-soft);
    box-shadow: 0 0 0 2px var(--accent-border);
  }
  .details { padding: 22px; overflow-wrap: anywhere; }
  .details code:first-child { font-size: 20px; white-space: pre-wrap; }
  h3 { margin: 16px 0 6px; }
  span { display: block; color: var(--text-muted); font-size: 12px; }
  .details span { margin: 22px 0 6px; }
</style>
