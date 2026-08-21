#!/usr/bin/env node
/**
 * consumer-smoke — cheap contract↔UI proof (T4): run the REAL
 * lib/agent-client.ts against the pact stub, then directly exercise every GET
 * interaction of the contract through the same __PACT_MOCK_URL__ indirection
 * the app uses in Storybook.
 *
 * agent-client surface is narrow: it only wraps POST /api/agent/[id]
 * (sendAgentCommand). The committed pact records no POST interaction — all 9
 * are GET (sessions, session detail, files, models, agent/running, home,
 * skills, worktrees). So:
 *   - sendAgentCommand is exercised as a WIRING proof: with the stub up, the
 *     base-url hook must rewrite the POST to the stub, which answers 404 for
 *     the unrecorded interaction -> AgentCommandError(status 404). A real-API
 *     call would not 404 here; a broken hook would hit the real origin.
 *   - the full REST scope is asserted via direct fetches of every GET
 *     interaction (paths/queries/shapes read from pacts/*.json at runtime),
 *     with the stub base set as __PACT_MOCK_URL__ exactly like preview.tsx.
 *
 * Exit 0 = the real client + contract agree through the stub; 1 otherwise.
 * All waits are bounded — a broken stub fails fast, never hangs.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const log = (m) => console.log(`[consumer-smoke] ${m}`);
// Every fetch is bounded so a hung/unresponsive endpoint fails the check
// instead of stalling the gate forever.
const FETCH_MS = 5000;
const fetchBounded = (url, init) =>
  fetch(url, { ...init, signal: AbortSignal.timeout(FETCH_MS) });

/** Pick a free TCP port on 127.0.0.1 (avoids clashes with a live stub). */
function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

/** True when nothing is listening on the port (orphan check). */
async function portClosed(port) {
  return await new Promise((resolve) => {
    const sock = net.connect({ host: "127.0.0.1", port });
    sock.once("connect", () => {
      sock.destroy();
      resolve(false);
    });
    sock.once("error", () => resolve(true));
    sock.setTimeout(1500, () => {
      sock.destroy();
      resolve(true);
    });
  });
}

/**
 * Wait for "stub ready on :<port>" on the server's stdout (bounded).
 * Always closes the readline, so no handle on server.stdout is left behind.
 */
async function waitForReady(server, port, timeoutMs = 20_000) {
  const rl = readline.createInterface({ input: server.stdout });
  try {
    return await new Promise((resolve) => {
      const timer = setTimeout(() => resolve(null), timeoutMs);
      rl.on("line", (line) => {
        if (line.includes(`stub ready on :${port}`)) {
          clearTimeout(timer);
          resolve(line);
        }
      });
      server.once("exit", () => {
        clearTimeout(timer);
        resolve(null);
      });
    });
  } finally {
    rl.close();
  }
}

/**
 * SIGTERM the server, wait bounded (5s), escalate to SIGKILL; never hangs.
 * Returns the exit code (or null after SIGKILL).
 */
async function stopServer(server) {
  if (server.exitCode !== null) return server.exitCode; // already exited
  server.kill("SIGTERM");
  const result = await Promise.race([
    new Promise((r) => server.once("exit", (c) => r({ code: c }))),
    new Promise((r) => setTimeout(() => r({ timedOut: true }), 5000)),
  ]);
  if (result.timedOut) {
    server.kill("SIGKILL");
    return await new Promise((r) => server.once("exit", (c) => r(c)));
  }
  return result.code;
}

/** Load the pact interactions + their recorded response bodies. */
function loadInteractions() {
  const pactsDir = path.join(ROOT, "pacts");
  const interactions = [];
  for (const file of fs.readdirSync(pactsDir).filter((f) => f.endsWith(".json")).sort()) {
    const pact = JSON.parse(fs.readFileSync(path.join(pactsDir, file), "utf8"));
    for (const i of pact.interactions ?? []) {
      interactions.push({
        file,
        description: i.description,
        method: i.request?.method,
        path: i.request?.path,
        query: i.request?.query ?? {},
        status: i.response?.status,
        body: i.response?.body,
      });
    }
  }
  return interactions;
}

async function main() {
  const port = Number(process.env.STUB_PORT ?? (await freePort()));
  const base = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ["scripts/pact-stub-server.mjs"], {
    cwd: ROOT,
    env: { ...process.env, STUB_PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let failures = 0;
  const fail = (msg) => {
    failures += 1;
    log(`FAIL ${msg}`);
  };

  try {
    // ---- wait for readiness -------------------------------------------------
    const readyLine = await waitForReady(server, port);
    if (!readyLine) {
      fail(`stub did not become ready on :${port} within 20s`);
      await stopServer(server);
      process.exitCode = 1;
      return;
    }
    log(`stub up: ${readyLine}`);

    // ---- real client: wiring + narrow-surface proof ---------------------------
    globalThis.__PACT_MOCK_URL__ = base;
    const { getApiBaseUrl, sendAgentCommand, AgentCommandError } = await import("jiti").then(
      async ({ createJiti }) => (await createJiti(import.meta.url).import("../lib/agent-client.ts")),
    );

    if (getApiBaseUrl() !== base) {
      fail(`getApiBaseUrl() = ${JSON.stringify(getApiBaseUrl())} (expected ${base})`);
    } else {
      log(`agent-client getApiBaseUrl() -> ${base} (hook wired)`);
    }

    const interactions = loadInteractions();
    const postCount = interactions.filter((i) => i.method === "POST").length;
    if (postCount > 0) {
      fail(`contract unexpectedly records ${postCount} POST interaction(s) — update this smoke`);
    } else {
      log("contract: 0 POST interactions — agent-client surface is narrow (POST /api/agent/[id] only)");
    }

    try {
      await sendAgentCommand("probe-session-0000", { command: "status" });
      fail("sendAgentCommand unexpectedly succeeded — stub has no POST interaction to serve");
    } catch (e) {
      if (e instanceof AgentCommandError && e.status === 404) {
        log("sendAgentCommand -> AgentCommandError(404) from the stub (request reached the stub; unrecorded POST correctly unmatched)");
      } else {
        fail(`sendAgentCommand threw ${e?.constructor?.name} ${e?.message} (expected AgentCommandError 404 from stub)`);
      }
    }

    // ---- full REST scope through the __PACT_MOCK_URL__ indirection -------------
    for (const { description, method, path: p, query, body } of interactions) {
      if (method !== "GET") continue;
      const url = new URL(p, base);
      for (const [k, vals] of Object.entries(query)) {
        for (const v of vals) url.searchParams.append(k, v);
      }
      const res = await fetchBounded(url.href);
      if (res.status !== 200) {
        fail(`${description} -> HTTP ${res.status} (expected 200)`);
        continue;
      }
      let parsed;
      try {
        parsed = await res.json();
      } catch {
        fail(`${description} -> 200 but body is not JSON`);
        continue;
      }
      const ct = res.headers.get("content-type") ?? "";
      if (!ct.includes("application/json")) {
        fail(`${description} -> content-type ${JSON.stringify(ct)} (expected application/json)`);
      }
      const expectedKeys = Object.keys(body ?? {});
      const missing = expectedKeys.filter((k) => !(k in parsed));
      if (missing.length > 0) {
        fail(`${description} -> response missing recorded top-level key(s): ${missing.join(", ")}`);
      } else {
        log(`ok   ${description} -> 200 JSON, top-level keys match contract (${expectedKeys.join(", ")})`);
      }
    }
  } catch (e) {
    fail(`unexpected error: ${e.message}`);
  } finally {
    const code = await stopServer(server);
    log(`stub server exited with code ${code}`);
    if (code !== 0) fail(`stub server exit code ${code} (expected 0 on clean shutdown)`);
    if (!(await portClosed(port))) {
      fail(`port :${port} still open after shutdown — orphaned stub process`);
    } else {
      log(`port :${port} released — no orphans`);
    }
  }

  if (failures > 0) {
    console.error(`\nconsumer-smoke: FAILED (${failures} check(s))`);
    process.exit(1);
  }
  console.log("\nconsumer-smoke: OK — real agent-client + contract agree through the stub");
  process.exit(0);
}

main();
