<script>
  import Layout from "./Layout.svelte"
  import { tokenizeDelin } from "../lib/highlight.js"

  const example = tokenizeDelin(String.raw`# Listen on the private network
server.host: "10.0.0.8"
server.port: 8080

health: {
  path: "/ready"
  timeout: 1.5
}
query:
  \\SELECT "name" FROM services
  \\WHERE tag = '#public'`)
</script>

<Layout active="manifesto">
  <article>
    <header>
      <div class="eyebrow">DELIN (.DLN) · MANIFESTO</div>
      <h1>Static data with explicit boundaries.</h1>
      <p>When you review a change to a config, schema or data document, you should be able to tell which value changed and where it belongs. Every tool that reads the file should see the same data.</p>
      <p>Delin (<code>.dln</code>, from <em>delineate</em>) is a static data language with explicit lexical boundaries. Whether you are writing a schema, a service config, a catalog or structured data, it should be comfortable to edit by hand and predictable to parse or generate, without turning into a programming language.</p>
      <nav class="actions" aria-label="Explore Delin">
        <a href="./compare.html">
          <span class="action-title">Compare Examples <span aria-hidden="true">→</span></span>
          <span class="action-desc">Delin vs JSON, YAML, TOML</span>
        </a>
        <a href="./playground.html">
          <span class="action-title">Playground <span aria-hidden="true">→</span></span>
          <span class="action-desc">Format & convert in browser</span>
        </a>
        <a href="./ecosystem.html">
          <span class="action-title">Install <span aria-hidden="true">→</span></span>
          <span class="action-desc">Rust, Python, JS & VS Code</span>
        </a>
      </nav>
    </header>

    <section>
      <h2>What Fails Today</h2>
      <p><strong>JSON</strong> is reliable on the wire. In a file you edit by hand, there’s no place for a comment or a trailing comma. SQL, prompts and regular expressions become single lines full of escapes. A single deeply nested field can take a dozen braces to express.</p>
      <p><strong>YAML</strong> makes indentation significant. Pasting a block one level too deep can silently change its parent. Depending on the schema, unquoted <code>NO</code>, <code>on</code>, <code>1.0</code> and dates can become booleans, numbers or timestamps. Anchors and merge keys can supply values from distant lines. The sheer size of the specification makes it hard to generate YAML that different readers interpret consistently.</p>
      <p><strong>TOML</strong> uses <code>[section]</code> and <code>[[array]]</code> headers to set the scope of subsequent keys. Moving a field past a header changes its parent. Nested tables scatter related fields across the file, and a JSON schema that calls for an explicit <code>null</code> has no direct TOML equivalent.</p>
    </section>

    <section>
      <h2>What Delin Does Instead</h2>
      <ol>
        <li><strong>Mark every boundary.</strong> Braces <code>{"{}"}</code> enclose objects and brackets <code>[]</code> enclose arrays. Indentation never changes the structure.</li>
        <li><strong>Keep related fields together.</strong> Use <code>#</code> for comments, omit commas between lines or leave a trailing comma. Keys like <code>$schema</code> and <code>$ref</code> can stand bare. Dotted paths fold into nested objects. Conflicts are errors, including attempts to reopen an explicit <code>{"{ ... }"}</code> object after it closes.</li>
        <li><strong>Write raw text line by line.</strong> Borrowing from Zig, Delin takes everything after a <code>\\</code> prefix literally, including quotes, backslashes and <code>#</code>. There’s no closing delimiter to collide with the text.</li>
        <li><strong>Round-trip predictably.</strong> The parser reads the input in a single <code>O(N)</code> pass with no external I/O. Signed 128-bit integers remain exact and distinct from finite floats. Formatting preserves comments and folded paths. Parse the result for the same value, or format it again for identical bytes.</li>
        <li><strong>Accept 100% of RFC 8259 JSON syntax.</strong> As a consequence of keeping the data model simple and delimiters explicit, any valid JSON document parses unchanged. Existing schemas and files work without a separate migration step.</li>
      </ol>
      <figure class="card">
        <figcaption class="card-header">service.dln</figcaption>
        <pre class="code">{#each example as token (token)}<span class={token.kind && "tok-" + token.kind}>{token.text}</span>{/each}</pre>
      </figure>
    </section>

    <section>
      <h2>What Delin Will Never Do</h2>
      <ul>
        <li>No variables, string interpolation, expressions or functions.</li>
        <li>No <code>include</code>, <code>import</code>, file access or network requests during parsing.</li>
        <li>No implicit type guessing or heuristics for unquoted strings.</li>
        <li>No stateful <code>[section]</code> or <code>[[array]]</code> headers.</li>
      </ul>
      <p>Data and computation belong in separate layers. When you need logic, generate <code>.dln</code> from code. The resulting file remains a self-contained value anyone can inspect.</p>
    </section>
  </article>
</Layout>

<style>
  article {
    max-width: 740px;
    margin: 0 auto;
    padding: 48px 0 64px;
    color: var(--text-secondary);
    font-size: 16px;
    line-height: 1.7;
  }

  .eyebrow { font: 600 12px var(--mono); letter-spacing: 0.1em; color: var(--accent); }
  h1, h2, strong { color: var(--text-primary); }
  h1 { margin: 16px 0 24px; text-wrap: balance; }
  p { font: inherit; }
  p + p, ul + p { margin-top: 16px; }
  article section { margin-top: 40px; padding: 32px 0 0; border-top: 1px solid var(--border); }
  code { font-size: 0.9em; color: var(--tok-key); }
  ol, ul { margin: 0; padding-left: 1.5em; }
  li::marker { color: var(--accent); font-family: var(--mono); }
  li + li { margin-top: 8px; }
  ol li + li { margin-top: 18px; }
  figure { margin: 24px 0 0; }
  figcaption { font-family: var(--mono); }

  .actions {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 14px;
    margin-top: 28px;
  }
  .actions a {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 14px 16px;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: var(--bg-surface);
    text-decoration: none;
    transition: border-color 140ms ease, background 140ms ease;
  }
  .actions a:hover {
    border-color: var(--accent-border);
    background: var(--bg-hover);
  }
  .action-title {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 14px;
    font-weight: 600;
    color: var(--text-primary);
    line-height: 1.35;
  }
  .action-title span {
    color: var(--accent);
    transition: transform 140ms ease;
  }
  .actions a:hover .action-title { color: var(--accent); }
  .actions a:hover .action-title span { transform: translateX(2px); }
  .action-desc {
    font-size: 12.5px;
    color: var(--text-muted);
    line-height: 1.45;
  }

  @media (max-width: 640px) {
    .actions { grid-template-columns: 1fr; }
  }
</style>
