<script>
  import { SCENARIOS, FEATURE_MATRIX } from "#website/lib/scenarios.js"
  import { highlightTokens } from "#website/lib/highlight.js"

  const formats = [
    ["delin", "Delin", "dln"],
    ["json", "JSON", "json"],
    ["yaml", "YAML", "yaml"],
    ["toml", "TOML", "toml"],
  ]
  let active = $state(0)
  let scenario = $derived(SCENARIOS[active])

  function navigate(event) {
    const count = SCENARIOS.length
    const next = {
      ArrowRight: (active + 1) % count,
      ArrowLeft: (active + count - 1) % count,
      Home: 0,
      End: count - 1,
    }[event.key]
    if (next === undefined) return
    event.preventDefault()
    active = next
    event.currentTarget.children[next].focus()
  }
</script>

<section id="showcases">
  <h2>Showcases</h2>
  <div class="tabs" role="tablist" tabindex="-1" aria-label="Scenarios" onkeydown={navigate}>
    {#each SCENARIOS as item, index (item.id)}
      <button type="button" class="tab" role="tab" id="scenario-{item.id}"
        aria-selected={active === index} aria-controls="comparison"
        tabindex={active === index ? 0 : -1} onclick={() => active = index}>
        {item.title}
      </button>
    {/each}
  </div>
  <div class="comparison" id="comparison" role="tabpanel" aria-labelledby="scenario-{scenario.id}">
    {#each formats as [format, label, extension] (format)}
      <article class="card {format}" aria-label="{label} (.{extension})">
        <div class="card-header">
          <span class="badge {format}">{label}</span>
          <code>{scenario.filename}.{extension}</code>
        </div>
        <pre class="code">{#each highlightTokens(scenario[format], format) as token}<span class={token.kind && "tok-" + token.kind}>{token.text}</span>{/each}</pre>
        <footer>
          <strong aria-hidden="true">{format === "delin" ? "✓" : "!"}</strong>
          {scenario.annotations[format]}
        </footer>
      </article>
    {/each}
  </div>
  <h3>Feature matrix</h3>
  <div class="card matrix">
    <table aria-label="Format capabilities">
      <thead>
        <tr>
          {#each FEATURE_MATRIX.columns as column (column)}
            <th scope="col">{column}</th>
          {/each}
        </tr>
      </thead>
      <tbody>
        {#each FEATURE_MATRIX.rows as row (row[0])}
          <tr>
            <th scope="row">{row[0]}</th>
            {#each row.slice(1) as value}<td>{value}</td>{/each}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>

<style>
  .comparison { display: grid; gap: 12px; grid-template-columns: 1fr; }
  @media (min-width: 720px) {
    .comparison { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  @media (min-width: 1180px) {
    .comparison { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  }
  article { display: flex; flex-direction: column; }
  article.delin { border-color: var(--accent-border); }
  article pre.code { flex: 1; min-height: 330px; max-height: 460px; border-radius: 0; }
  footer {
    display: flex;
    gap: 9px;
    padding: 14px;
    border-top: 1px solid var(--border);
    font-size: 13px;
    color: var(--text-secondary);
  }
  strong {
    flex: 0 0 19px;
    height: 19px;
    line-height: 19px;
    font-size: 11px;
    border-radius: 50%;
    text-align: center;
    color: var(--warn);
    background: var(--warn-soft);
  }
  .delin strong { color: var(--ok); background: var(--ok-soft); }
  h3 { margin: 26px 0 12px; }
  .matrix { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; text-align: left; white-space: nowrap; }
  th, td { padding: 11px 16px; }
  thead { background: var(--bg-elevated); }
  tbody tr { border-top: 1px solid var(--border); }
  td { color: var(--text-secondary); }
  tr > :nth-child(2) { background: var(--accent-soft); color: var(--accent); }
</style>
