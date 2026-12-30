<script>
  import { onMount } from "svelte"
  import { loadWasm, run } from "#/lib/wasm.js"
  import { tokenizeDelin, tokenizeJson } from "#/lib/highlight.js"
  import { PLAYGROUND_PRESETS } from "#/lib/scenarios.js"

  const modes = [
    { label: "Formatted .dln", op: 0 },
    { label: "Compact .dln", op: 5 },
    { label: "Pretty JSON", op: 1 },
    { label: "Compact JSON", op: 2 },
    { label: "Strict JSON → .dln", op: 3 },
  ]
  let wasm = $state.raw(null)
  let loadError = $state("")
  let source = $state(PLAYGROUND_PRESETS[0].source)
  let op = $state(PLAYGROUND_PRESETS[0].op)
  let editor
  let gutter
  let feedback = $state("")
  let lines = $derived(source.split("\n").map((_, index) => index + 1).join("\n"))
  let result = $derived(wasm && run(wasm, op, source))
  let error = $derived(loadError || (result?.status ? result.text : ""))
  let output = $derived(result?.status === 0 ? result.text : "")
  let tokens = $derived(op === 1 || op === 2 ? tokenizeJson(output) : tokenizeDelin(output))

  onMount(() => {
    loadWasm("./delin_wasm.wasm").then(
      exports => wasm = exports,
      reason => loadError = reason.message,
    )
  })

  function choosePreset(preset) {
    source = preset.source
    op = preset.op
    feedback = ""
    editor.scrollTo(0, 0)
  }

  function edit(event) {
    if (event.key !== "Tab" || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return
    event.preventDefault()
    editor.setRangeText("  ", editor.selectionStart, editor.selectionEnd, "end")
    source = editor.value
    feedback = ""
  }

  function navigate(event) {
    const count = modes.length
    const index = modes.findIndex(mode => mode.op === op)
    const next = {
      ArrowLeft: (index + count - 1) % count,
      ArrowRight: (index + 1) % count,
      Home: 0,
      End: count - 1,
    }[event.key]
    if (next === undefined) return
    event.preventDefault()
    op = modes[next].op
    feedback = ""
    event.currentTarget.children[next].focus()
  }

  async function copyOutput() {
    try {
      await navigator.clipboard.writeText(output)
      feedback = "Copied"
    } catch {
      feedback = "Copy failed"
    }
  }

  $effect(() => {
    if (!feedback) return
    const timer = setTimeout(() => feedback = "", 1800)
    return () => clearTimeout(timer)
  })
</script>

<section id="playground">
  <div class="heading">
    <h2>Playground</h2>
    <span role="status" class={{ error }}>
      {#if error}WASM · Error{:else if result}WASM · Ready · {result.bytes} output bytes{:else}Loading WASM…{/if}
    </span>
  </div>
  <div class="tabs" role="group" aria-label="Input presets">
    {#each PLAYGROUND_PRESETS as preset (preset.label)}
      <button type="button" class="tab" aria-pressed={source === preset.source}
        onclick={() => choosePreset(preset)}>{preset.label}</button>
    {/each}
  </div>
  <div class="tabs" role="tablist" tabindex="-1" aria-label="Output mode" onkeydown={navigate}>
    {#each modes as mode (mode.op)}
      <button type="button" class="tab" role="tab" id="mode-{mode.op}"
        aria-controls="output" aria-selected={op === mode.op} tabindex={op === mode.op ? 0 : -1}
        onclick={() => { op = mode.op; feedback = "" }}>{mode.label}</button>
    {/each}
  </div>
  {#if error}
    <pre class="error" role="alert">{error}</pre>
  {/if}
  <div class="panels">
    <div class="card">
      <div class="card-header">
        <label for="source">Input</label>
        <span>Tab inserts 2 spaces</span>
      </div>
      <div class="editor">
        <pre bind:this={gutter} aria-hidden="true">{lines}</pre>
        <textarea id="source" bind:this={editor} bind:value={source} wrap="off"
          spellcheck="false" autocapitalize="off" autocomplete="off"
          onkeydown={edit} oninput={() => feedback = ""}
          onscroll={() => gutter.scrollTop = editor.scrollTop}></textarea>
      </div>
    </div>
    <div class="card" id="output" role="tabpanel" aria-labelledby="mode-{op}">
      <div class="card-header">
        Output
        <button type="button" disabled={!output} onclick={copyOutput}>{feedback || "Copy Output"}</button>
      </div>
      <pre class={["code", { compact: op === 5 || op === 2 }]}>{#each tokens as token}<span class={token.kind && "tok-" + token.kind}>{token.text}</span>{/each}</pre>
    </div>
  </div>
</section>

<style>
  .heading { display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; }
  .heading span { color: var(--ok); font-size: 13px; margin-bottom: 18px; }
  pre.error {
    padding: 12px 16px;
    background: var(--danger-soft);
    border: 1px solid var(--danger);
    border-radius: 10px;
    margin-bottom: 16px;
    overflow: auto;
  }
  .heading .error, pre.error { color: var(--danger); }
  .panels {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 16px;
    --height: clamp(320px, 50vh, 520px);
  }
  @media (min-width: 800px) {
    .panels { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  .card-header span { color: var(--text-muted); font-size: 12px; }
  .card-header button { color: var(--accent); }
  .card-header button:disabled { color: var(--text-muted); cursor: default; }
  .editor, .code { height: var(--height); }
  pre.compact { white-space: pre-wrap; overflow-wrap: anywhere; }
  .editor {
    display: flex;
    background: var(--bg-code);
    overflow: hidden;
    border-radius: 0 0 11px 11px;
  }
  .editor pre {
    flex: none;
    overflow: hidden;
    padding: 16px 12px 40px;
    text-align: right;
    color: var(--text-muted);
    border-right: 1px solid var(--border);
    user-select: none;
  }
  textarea {
    flex: 1;
    min-width: 0;
    padding: 16px;
    margin: 0;
    border: 0;
    resize: none;
    color: var(--text-primary);
    background: transparent;
    outline-offset: -2px;
  }
</style>
