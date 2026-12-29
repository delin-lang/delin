import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const testDir = dirname(fileURLToPath(import.meta.url));
const treeSitterDir = resolve(testDir, "..");
const repoRoot = resolve(testDir, "../../..");
const validDir = join(repoRoot, "conformance", "valid");
const invalidDir = join(repoRoot, "conformance", "invalid");

const excluded = new Set([
  "01_duplicate_leaf_key.dln",
  "02_scalar_object_conflict.dln",
  "03_reopened_explicit_object.dln",
  "04_explicit_over_implicit_object.dln",
  "07_unpaired_surrogate.dln",
  "11_utf8_bom.dln", // Tree-sitter consumes the BOM before parsing.
  "12_duplicate_folded_leaf_key.dln",
  "13_scalar_over_implicit_object.dln",
  "14_reopened_explicit_nested_path.dln",
  "19_unpaired_low_surrogate.dln",
  "20_reversed_surrogate_pair.dln",
  "26_i128_overflow_positive.dln",
  "27_i128_overflow_negative.dln",
  "28_float_overflow_infinity.dln",
  "30_max_depth_exceeded_129.dln",
  "31_max_depth_folded_path_129.dln",
]);

function fixtures(dir, skip = new Set()) {
  return readdirSync(dir, { recursive: true })
    .filter(name => name.endsWith(".dln") && !name.endsWith(".fmt.dln") && !skip.has(name))
    .sort()
    .map(name => join(dir, name));
}

function run(args, expectedStatus = 0) {
  const bin = process.env.TREE_SITTER_BIN;
  const result = spawnSync(bin || "npx", bin ? args : ["--yes", "tree-sitter-cli@0.26.8", ...args], {
    cwd: treeSitterDir,
    encoding: "utf8",
  });
  if (result.error) throw result.error;
  assert.equal(result.status, expectedStatus, result.stderr || result.stdout);
  return result.stdout;
}

function checkParses(files, successful) {
  const output = run(["parse", "-p", treeSitterDir, "--json-summary", "-q", ...files], successful ? 0 : 1);
  const summaryStart = output.search(/^\{/m);
  assert.notEqual(summaryStart, -1, "Missing Tree-sitter JSON summary");
  const summary = JSON.parse(output.slice(summaryStart));
  assert.equal(summary.parse_summaries.length, files.length);
  assert.equal(summary.cumulative_stats.successful_parses, successful ? files.length : 0);
  for (const entry of summary.parse_summaries) {
    assert.equal(entry.successful, successful, entry.file);
  }
  return summary.cumulative_stats;
}

function checkCommentScaling() {
  const dir = mkdtempSync(join(tmpdir(), "tree-sitter-delin-"));
  try {
    const file = join(dir, "comments.dln");
    writeFileSync(file, "# comment\n".repeat(16_000));
    const { secs, nanos } = checkParses([file], true).total_duration;
    const parseMs = secs * 1000 + nanos / 1e6;
    assert.ok(parseMs < 200, `Parsing 16,000 comments took ${parseMs} ms, expected under 200 ms`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const valid = fixtures(validDir);
const invalid = fixtures(invalidDir, excluded);
assert.equal(valid.length, 24);
assert.equal(invalid.length, 23);
checkParses(valid, true);
checkParses(invalid, false);
checkCommentScaling();

const samples = [
  "04_keys_and_path_folding.dln",
  "05_zig_block_strings.dln",
  "08_inline_and_hugged_layout.dln",
].map(name => join(validDir, name));

const queries = ["highlights.scm", "folds.scm", "indents.scm"];
for (const name of queries) {
  const query = join(treeSitterDir, "queries", name);
  const output = run(["query", "-p", treeSitterDir, "-c", query, ...samples]);
  assert.match(output, /capture:/, `No captures for ${name}`);
}

console.log(`Tree-sitter: ${valid.length} valid, ${invalid.length} rejected, ${queries.length} queries passed`);
