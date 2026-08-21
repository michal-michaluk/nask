import assert from "node:assert/strict";
import test from "node:test";
import { execFile } from "node:child_process";
import { promisify } from "util";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { buildRagSearchArgs, parseRagOutput } = await jiti.import("./rag-search-tool.ts");

const execFileAsync = promisify(execFile);

// Probe: warm up the embedding model and verify the nask collection is available.
// The first `rag search` call loads the ONNX model (~15-90 s), so we do it once
// here at module scope rather than inside the test itself.
let ragAvailable = false;
try {
  const { stdout } = await execFileAsync(
    "rag",
    ["search", "--json", "-k", "1", "--collection", "nask", "domena"],
    { timeout: 180_000, maxBuffer: 1024 * 1024 },
  );
  const parsed = JSON.parse(stdout.trim());
  ragAvailable = Array.isArray(parsed) && parsed.length > 0;
} catch {
  ragAvailable = false;
}

test("integration: rag CLI returns valid KB results for a real query", { skip: !ragAvailable }, async () => {
  // Use the same args builder the tool uses
  const args = buildRagSearchArgs("domena .pl", 3);
  const { stdout } = await execFileAsync("rag", args, {
    timeout: 60_000,
    maxBuffer: 16 * 1024 * 1024,
  });

  // Parse through the same function the tool uses
  const { results } = parseRagOutput(stdout);

  // --- Shape assertions ---
  assert.ok(Array.isArray(results), "results must be an array");
  assert.ok(results.length > 0, "results must be non-empty");
  assert.ok(results.length <= 3, `k=3 max, got ${results.length} results`);

  for (const item of results) {
    // Required fields from the spec contract
    assert.ok(typeof item.file === "string", `file must be a string, got ${typeof item.file}`);
    assert.ok(
      item.file.startsWith("nask/"),
      `file '${item.file}' must start with 'nask/'`,
    );
    assert.ok(
      typeof item.heading === "string",
      `heading must be a string, got ${typeof item.heading}`,
    );
    assert.ok(typeof item.score === "number", `score must be a number, got ${typeof item.score}`);
    assert.ok(item.score >= 0 && item.score <= 1, `score ${item.score} out of [0, 1] range`);

    // Other fields guaranteed by the CLI contract
    assert.ok(
      typeof item.snippet === "string",
      `snippet must be a string, got ${typeof item.snippet}`,
    );
    assert.equal(item.collection, "nask", `collection must be 'nask', got '${item.collection}'`);
    assert.ok(
      Number.isInteger(item.line_start),
      `line_start must be integer, got ${item.line_start}`,
    );
    assert.ok(
      Number.isInteger(item.line_end),
      `line_end must be integer, got ${item.line_end}`,
    );
  }
});
