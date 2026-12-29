<script module>
  import rawSpec from "virtual:delin-spec"
  import Layout from "./Layout.svelte"

  const banners = [...rawSpec.matchAll(/^; -+\r?\n; (\d+)\. (.+)\r?\n; -+\r?\n/gm)]
  const preamble = rawSpec.slice(0, banners[0].index)
    .replace(/^; =+$/gm, "")
    .replace(/^; ?/gm, "")
    .trim()
  const version = preamble.match(/^Version:\s*(.+)$/m)?.[1]
  const sections = banners.map((banner, index) => ({
    number: banner[1],
    title: banner[2],
    tokens: highlight(rawSpec.slice(banner.index + banner[0].length, banners[index + 1]?.index)),
  }))

  function highlight(source) {
    const pattern = /(;[^\r\n]*)|(^[a-zA-Z][\w-]*(?=[ \t]*=))|(%x[\da-fA-F]+(?:[.-][\da-fA-F]+)*)|(\d+)|([=/*\[\]()])/gm
    const classes = ["tok-comment", "tok-key", "tok-prefix", "tok-integer", "tok-punct"]
    const tokens = []
    let cursor = 0
    for (const match of source.matchAll(pattern)) {
      if (cursor < match.index) tokens.push({ text: source.slice(cursor, match.index) })
      const kind = classes.findIndex((_, i) => match[i + 1] !== undefined)
      tokens.push({ text: match[0], className: classes[kind] })
      cursor = match.index + match[0].length
    }
    if (cursor < source.length) tokens.push({ text: source.slice(cursor) })
    return tokens
  }
</script>

<Layout active="spec">
  <article>
    <header>
      <div class="eyebrow">{version ? `Delin ${version} · ` : ""}RFC 5234 ABNF · UTF-8</div>
      <h1>Specification</h1>
      <p>The Delin grammar defines how a document maps to a single JSON-equivalent value.</p>
      <div class="utilities">
        <a href="./delin.abnf" download="delin.abnf">Download delin.abnf</a>
        <a href="https://github.com/delin-lang/delin/blob/main/spec/delin.abnf">View source on GitHub ↗</a>
      </div>
    </header>

    <nav class="tabs" aria-label="Specification sections">
      {#each sections as { number, title } (number)}
        <a class="tab" href="#section-{number}">{number}. {title.split(" (")[0]}</a>
      {/each}
    </nav>

    <pre class="card preamble">{preamble}</pre>
    {#each sections as { number, title, tokens } (number)}
      <section id="section-{number}">
        <h2>{number}. {title}</h2>
        <pre class="card"><code>{#each tokens as token}<span class={token.className}>{token.text}</span>{/each}</code></pre>
      </section>
    {/each}
  </article>
</Layout>

<style>
  article { max-width: 920px; margin: 0 auto; padding: 40px 0 64px; }
  .eyebrow { color: var(--accent); font: 600 12px var(--mono); letter-spacing: 0.06em; }
  h1 { margin: 10px 0 12px; }
  .utilities { display: flex; flex-wrap: wrap; gap: 8px 20px; margin: 16px 0 28px; font-size: 13px; }
  a { color: var(--text-secondary); text-decoration: none; }
  a:hover { color: var(--accent); }
  .utilities a { text-decoration: underline; text-underline-offset: 4px; text-decoration-color: var(--border-strong); }
  nav.tabs { flex-wrap: wrap; white-space: normal; margin-bottom: 20px; }
  article section { padding: 36px 0 0; }
  pre { padding: clamp(16px, 3vw, 28px); overflow-x: auto; background: var(--bg-code); line-height: 1.65; }
  .preamble { white-space: pre-wrap; overflow-wrap: anywhere; color: var(--text-secondary); background: var(--bg-surface); }
</style>
