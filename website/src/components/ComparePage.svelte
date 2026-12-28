<script>
  import Layout from "./Layout.svelte"
  import Showcases from "./Showcases.svelte"
  import SyntaxAnatomy from "./SyntaxAnatomy.svelte"
</script>

<Layout active="compare">
  <header>
    <h1>Compare formats</h1>
    <p>Read the same data in Delin, JSON, YAML and TOML, then select a token to inspect its role in Delin.</p>
  </header>
  <Showcases />
  <SyntaxAnatomy />
</Layout>

<style>
  header { padding-top: 36px; }
  p { margin-top: 12px; font-size: 16px; }
</style>
