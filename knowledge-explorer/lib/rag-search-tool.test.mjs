import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const {
  RAG_SEARCH_EXTENSION_NAME,
  buildRagSearchArgs,
  clampK,
  createRagSearchToolDefinition,
  parseRagOutput,
  ragSearchExtension,
  searchKnowledgeBase,
} = await jiti.import("./rag-search-tool.ts");

const SAMPLE_RESULTS = [
  {
    file: "nask/domeny/technika-rejestru/whois-rdap/prywatnosc.md",
    line_start: 1,
    line_end: 2,
    heading: "Polityka prywatności Rejestru domeny .pl",
    collection: "nask",
    score: 0.902,
    snippet: "# Polityka prywatności Rejestru domeny .pl\n...",
  },
  {
    file: "nask/domeny/technika-rejestru/whois-rdap/dane.md",
    line_start: 5,
    line_end: 6,
    heading: "Dane WHOIS",
    collection: "nask",
    score: 0.71,
    snippet: "# Dane WHOIS\n...",
  },
];

/** In-memory `execFile` mock recording calls. */
function createFakeExecFile({ stdout = "", stderr = "", error } = {}) {
  const calls = [];
  const impl = async (command, args, options) => {
    calls.push({ command, args, options });
    if (error) throw error;
    return { stdout, stderr };
  };
  return { impl, calls };
}

test("extension shape: name, hidden, registers rag_search via factory", () => {
  assert.equal(ragSearchExtension.name, RAG_SEARCH_EXTENSION_NAME);
  assert.equal(ragSearchExtension.hidden, true);
  assert.equal(typeof ragSearchExtension.factory, "function");

  let registered;
  ragSearchExtension.factory({ registerTool: (tool) => { registered = tool; } });
  assert.ok(registered, "factory must call pi.registerTool");
  assert.equal(registered.name, "rag_search");
  assert.equal(registered.label, "rag_search");
  assert.equal(registered.parameters.properties.query.type, "string");
  assert.equal(registered.parameters.properties.k.type, "number");
  assert.deepEqual(registered.parameters.required, ["query"]);
});

test("happy path: parses JSON array from stdout, trims, builds correct CLI args", async () => {
  const stdout = `\n  ${JSON.stringify(SAMPLE_RESULTS)}  \n`;
  const fake = createFakeExecFile({ stdout });
  const output = await searchKnowledgeBase("domena .pl", undefined, { execFileImpl: fake.impl });

  assert.deepEqual(output.results, SAMPLE_RESULTS);
  assert.equal(output.raw, JSON.stringify(SAMPLE_RESULTS));
  assert.equal(fake.calls.length, 1);
  assert.equal(fake.calls[0].command, "rag");
  assert.deepEqual(fake.calls[0].args, ["search", "--json", "-k", "5", "--collection", "nask", "domena .pl"]);
  assert.equal(fake.calls[0].options.signal, undefined);
  assert.equal(fake.calls[0].options.timeout, 60_000);
  assert.equal(fake.calls[0].options.maxBuffer, 16 * 1024 * 1024);
});

test("k clamp: 0 -> 1, 99 -> 10, omitted -> 5, in-range kept", () => {
  assert.equal(clampK(0), 1);
  assert.equal(clampK(-3), 1);
  assert.equal(clampK(99), 10);
  assert.equal(clampK(undefined), 5);
  assert.equal(clampK(3), 3);
  assert.equal(clampK(2.9), 2);
  assert.equal(clampK(NaN), 5);
});

test("k clamp flows into CLI args", () => {
  assert.deepEqual(buildRagSearchArgs("q", 0), ["search", "--json", "-k", "1", "--collection", "nask", "q"]);
  assert.deepEqual(buildRagSearchArgs("q", 99), ["search", "--json", "-k", "10", "--collection", "nask", "q"]);
  assert.deepEqual(buildRagSearchArgs("q", undefined), ["search", "--json", "-k", "5", "--collection", "nask", "q"]);
});

test("stderr is ignored: model-load warnings do not break parsing", async () => {
  const stderr = "Loading embedding model...\nwarn: model weights initialized\n";
  const fake = createFakeExecFile({ stdout: JSON.stringify(SAMPLE_RESULTS), stderr });
  const output = await searchKnowledgeBase("domena .pl", 3, { execFileImpl: fake.impl });

  assert.deepEqual(output.results, SAMPLE_RESULTS);
  assert.ok(!output.raw.includes("Loading"));
  assert.ok(!output.raw.includes("warn"));
});

test("tool execute returns raw stdout JSON as content and parsed results as details", async () => {
  const stdout = JSON.stringify(SAMPLE_RESULTS);
  const fake = createFakeExecFile({ stdout, stderr: "model warning" });
  const tool = createRagSearchToolDefinition(fake.impl);

  const result = await tool.execute("call-1", { query: "whois", k: 2 }, undefined, undefined, {});

  assert.deepEqual(result.content, [{ type: "text", text: stdout }]);
  assert.deepEqual(result.details, SAMPLE_RESULTS);
  assert.equal(fake.calls[0].args[3], "2");
});

test("CLI missing from PATH (ENOENT) -> readable 'rag CLI unavailable' error", async () => {
  const fake = createFakeExecFile({
    error: Object.assign(new Error("spawn rag ENOENT"), { code: "ENOENT" }),
  });
  await assert.rejects(
    searchKnowledgeBase("domena .pl", undefined, { execFileImpl: fake.impl }),
    /rag CLI unavailable: 'rag' was not found in PATH/,
  );
});

test("non-zero exit -> readable 'rag search failed: command exited with code N' error", async () => {
  const fake = createFakeExecFile({
    error: Object.assign(new Error("Command failed: rag search --json"), { code: 2 }),
  });
  await assert.rejects(
    searchKnowledgeBase("domena .pl", undefined, { execFileImpl: fake.impl }),
    /rag search failed: command exited with code 2/,
  );
});

test("invalid JSON on stdout -> readable 'rag search failed' error", async () => {
  const fake = createFakeExecFile({ stdout: "not json at all" });
  await assert.rejects(
    searchKnowledgeBase("domena .pl", undefined, { execFileImpl: fake.impl }),
    /rag search failed: invalid JSON output from rag CLI/,
  );
});

test("non-array JSON on stdout -> readable error", async () => {
  const fake = createFakeExecFile({ stdout: '{"file":"nask/x.md"}' });
  await assert.rejects(
    searchKnowledgeBase("domena .pl", undefined, { execFileImpl: fake.impl }),
    /rag search failed: rag CLI returned a non-array JSON value/,
  );
});

test("parseRagOutput trims surrounding whitespace", () => {
  const output = parseRagOutput(`\n\t${JSON.stringify(SAMPLE_RESULTS)}\n`);
  assert.deepEqual(output.results, SAMPLE_RESULTS);
  assert.equal(output.raw, JSON.stringify(SAMPLE_RESULTS));
});
