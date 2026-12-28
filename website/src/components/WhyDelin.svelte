<script>
  const features = [
    ["Indentation-insensitive scopes", "Braces and brackets define nesting. Moving a line left or right keeps it in the same scope."],
    ["100% RFC 8259 JSON superset", "Start with JSON syntax, including root arrays and scalars. Add comments and bare keys where they help."],
    ["Raw \\\\ blocks & folded paths", "Write server.port in one line. Prefix each line of SQL or a prompt with two backslashes to keep quotes literal."],
    ["Deterministic bidirectional formatting", "Convert between JSON and Delin. Formatting Delin preserves comments and folded paths, and a second pass produces identical bytes."],
  ]
</script>

<section id="why-delin">
  <h2>Why Delin</h2>
  <div>
    {#each features as [title, description] (title)}
      <article class="card">
        <h3>{title}</h3>
        <p>{description}</p>
      </article>
    {/each}
  </div>
</section>

<style>
  div { display: grid; gap: 14px; }
  article { padding: 20px; }
  h3 { margin: 0 0 9px; font-size: 16px; }
  @media (min-width: 640px) {
    div { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  @media (min-width: 1100px) {
    div { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  }
</style>
