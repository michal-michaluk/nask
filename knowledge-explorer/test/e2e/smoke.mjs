import assert from "node:assert/strict";
import test from "node:test";
import { spawn } from "node:child_process";

const BASE = "http://127.0.0.1:30141";
const CWD = "/Users/michal/workspace/bottega-ai-mind/eval/nask";
const PROJECT_ROOT = "/Users/michal/workspace/bottega-ai-mind/eval/nask/knowledge-explorer";

// --- Server lifecycle ---

let serverProcess = null;

async function isServerListening() {
  // Use /api/home (lightweight, no broken imports) as health check
  try {
    const res = await fetch(`${BASE}/api/home`, { signal: AbortSignal.timeout(2000) });
    return res.ok;
  } catch {
    return false;
  }
}

async function waitForServer(ms = 30_000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (await isServerListening()) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Server did not start within ${ms}ms`);
}

// --- SSE: read first N data/event lines then disconnect ---

async function readFirstSseLines(url, { signal, maxLines = 3, readTimeoutMs = 5000 } = {}) {
  const res = await fetch(url, { signal });
  assert.strictEqual(res.status, 200, `SSE endpoint should return 200, got ${res.status}`);
  assert.strictEqual(
    res.headers.get("content-type")?.toLowerCase().includes("text/event-stream"),
    true,
    "SSE response should have content-type: text/event-stream"
  );

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const lines = [];

  const readWithTimeout = async () => {
    const timeoutSignal = AbortSignal.timeout(readTimeoutMs);
    while (!signal?.aborted && !timeoutSignal.aborted && lines.length < maxLines) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: !done });

      // Split into individual lines
      const allLines = buffer.split("\n");
      buffer = allLines.pop() ?? ""; // keep incomplete line in buffer
      for (const line of allLines) {
        const trimmed = line.trim();
        if (trimmed.length > 0) {
          lines.push(trimmed);
          if (lines.length >= maxLines) break;
        }
      }
    }
    return lines;
  };

  try {
    return await readWithTimeout();
  } finally {
    // Ensure reader is released (no need to consume the rest)
    reader.cancel().catch(() => {});
  }
}

// --- Tests ---

test("smoke — API contract verification", { timeout: 30_000 }, async (t) => {
  // --- Setup: ensure dev server is running ---
  if (!(await isServerListening())) {
    serverProcess = spawn("npm", ["run", "dev"], {
      cwd: PROJECT_ROOT,
      stdio: "pipe",
      detached: false,
      env: { ...process.env },
    });
    serverProcess.stdout?.setEncoding("utf8");
    serverProcess.stderr?.setEncoding("utf8");

    let serverLog = "";
    serverProcess.stdout?.on("data", (chunk) => { serverLog += chunk; });
    serverProcess.stderr?.on("data", (chunk) => { serverLog += chunk; });

    t.diagnostic("Waiting for dev server on port 30141...");
    await waitForServer(30_000);
    t.diagnostic("Dev server is ready");
  } else {
    t.diagnostic("Dev server already running on port 30141");
  }

  t.after(async () => {
    if (serverProcess && !serverProcess.killed) {
      serverProcess.kill("SIGTERM");
      await new Promise((r) => setTimeout(r, 500));
    }
  });

  // --- Step 1: Create session (no initialModel — let settings defaults apply) ---
  t.diagnostic("Creating session...");
  const createRes = await fetch(`${BASE}/api/agent/new`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      cwd: CWD,
      toolNames: ["rag_search", "read"],
      thinkingLevel: "high",
      type: "ensure_session",
    }),
  });

  assert.strictEqual(
    createRes.status,
    200,
    `Session creation should return 200, got ${createRes.status}`
  );
  const createData = await createRes.json();
  assert.strictEqual(createData.success, true, "Session creation should succeed");
  assert.ok(
    typeof createData.sessionId === "string" && createData.sessionId.length > 0,
    `sessionId should be a non-empty string, got ${typeof createData.sessionId}: ${createData.sessionId}`
  );
  const sessionId = createData.sessionId;
  t.diagnostic(`Session created: ${sessionId}`);

  // --- Step 2: Send prompt (expect 200, not 202 — actual API returns 200) ---
  t.diagnostic("Sending prompt...");
  const promptRes = await fetch(`${BASE}/api/agent/${sessionId}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "prompt", text: "Co to jest OSE?" }),
  });

  assert.strictEqual(
    promptRes.status,
    200,
    `Prompt should return 200, got ${promptRes.status}`
  );
  const promptData = await promptRes.json();
  assert.strictEqual(promptData.success, true, "Prompt should be accepted");

  // --- Step 3: Verify SSE connection delivers events (do NOT wait for AI reply) ---
  t.diagnostic("Establishing SSE connection...");
  const sseAc = new AbortController();
  const sseLines = await readFirstSseLines(
    `${BASE}/api/agent/${sessionId}/events`,
    { signal: sseAc.signal, maxLines: 3, readTimeoutMs: 5000 }
  );
  sseAc.abort();

  t.diagnostic(`SSE delivered ${sseLines.length} line(s): ${JSON.stringify(sseLines.slice(0, 3))}`);

  // At least one event or data line was received (proves SSE stream works)
  assert.ok(sseLines.length > 0, "SSE stream should deliver at least one line");

  t.diagnostic("Smoke test passed — API contract verified");
});
