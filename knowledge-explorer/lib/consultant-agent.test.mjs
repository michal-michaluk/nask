import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { loadConsultantAgent } = await jiti.import("./consultant-agent.ts");

const BODY = [
  "# Consultant — asystent obsługi klienta NASK",
  "",
  "Jesteś asystentem obsługi klienta NASK. Odpowiadasz wyłącznie na podstawie bazy wiedzy `nask`.",
].join("\n");

function fixture(frontmatter, body = BODY) {
  return `---\n${frontmatter}\n---\n\n${body}\n`;
}

async function withTempDir(run) {
  const dir = await mkdtemp(join(tmpdir(), "consultant-agent-"));
  try {
    return await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("happy path: returns body as systemPrompt and tools with ext: prefix stripped", async () => {
  await withTempDir(async (dir) => {
    const file = join(dir, "consultant.md");
    await writeFile(
      file,
      fixture("name: consultant\ndescription: test\ntools: ext:rag_search, read"),
    );

    const agent = await loadConsultantAgent(file);

    assert.equal(agent.systemPrompt, BODY);
    assert.deepEqual(agent.toolNames, ["rag_search", "read"]);
  });
});

test("missing file: throws a readable error naming the path", async () => {
  await assert.rejects(
    loadConsultantAgent("/nonexistent/consultant-agent/consultant.md"),
    (error) => {
      assert.match(error.message, /Cannot read consultant agent file/);
      assert.match(error.message, /consultant\.md/);
      return true;
    },
  );
});

test("missing frontmatter: throws a readable error", async () => {
  await withTempDir(async (dir) => {
    const file = join(dir, "consultant.md");
    await writeFile(file, "# just a body, no frontmatter\n");

    await assert.rejects(
      loadConsultantAgent(file),
      /missing or invalid frontmatter/,
    );
  });
});

test("unparseable frontmatter: throws a readable error", async () => {
  await withTempDir(async (dir) => {
    const file = join(dir, "consultant.md");
    await writeFile(file, "---\nname: [unclosed\n---\nbody\n");

    await assert.rejects(
      loadConsultantAgent(file),
      /missing or invalid frontmatter/,
    );
  });
});

test("ext: prefix is stripped from every tools entry; bare entries pass through", async () => {
  await withTempDir(async (dir) => {
    const file = join(dir, "consultant.md");
    await writeFile(
      file,
      fixture('tools: "ext:rag_search, read, ext: bash, ext:rag_write, bare_tool"'),
    );

    const agent = await loadConsultantAgent(file);

    assert.deepEqual(agent.toolNames, ["rag_search", "read", "bash", "rag_write", "bare_tool"]);
  });
});

test("missing tools frontmatter: empty toolNames instead of an error", async () => {
  await withTempDir(async (dir) => {
    const file = join(dir, "consultant.md");
    await writeFile(file, fixture("name: consultant"));

    const agent = await loadConsultantAgent(file);

    assert.equal(agent.systemPrompt, BODY);
    assert.deepEqual(agent.toolNames, []);
  });
});
