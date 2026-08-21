#!/usr/bin/env node
/**
 * stub-smoke — T4 gate check: start the pact stub server and prove the
 * committed contract is served with its recorded semantics.
 *
 * The interaction SET is read from pacts/*.json at runtime — paths, queries
 * and shapes are never hardcoded. (The /api/sessions shape probe and the
 * unmatched-404 probe below are literal smoke assertions mandated by the T4
 * contract; everything else is derived from the pact files.)
 *   1. GET /api/sessions → 200 with a JSON body containing a non-empty
 *      `sessions` array.
 *   2. EVERY GET interaction in the pact resolves with 200 + JSON — including
 *      exact-match path+query interactions such as
 *      /api/files/Users/.../AGENTS.md?type=read and /api/models?cwd=...
 *   3. CORS: responses carry access-control-allow-origin: *.
 *   4. An unmatched request returns 404 (exact-match stub, not a catch-all).
 *
 * Uses an ephemeral port by default (STUB_PORT overrides). Kills the stub,
 * waits for full exit and asserts the port is released — no orphan processes.
 * All waits are bounded — a broken stub fails fast, never hangs.
 *
 * Exit 0 = contract served correctly; 1 otherwise.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const log = (m) => console.log(`[stub-smoke] ${m}`);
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

/** All GET interactions across pacts/*.json, with a ready-to-fetch URL. */
function pactGetInteractions(base) {
  const pactsDir = path.join(ROOT, "pacts");
  const interactions = [];
  for (const file of fs.readdirSync(pactsDir).filter((f) => f.endsWith(".json")).sort()) {
    const pact = JSON.parse(fs.readFileSync(path.join(pactsDir, file), "utf8"));
    for (const i of pact.interactions ?? []) {
      if (i.request?.method !== "GET") continue;
      const url = new URL(i.request.path, base);
      for (const [k, vals] of Object.entries(i.request.query ?? {})) {
        for (const v of vals) url.searchParams.append(k, v);
      }
      interactions.push({ file, description: i.description, url: url.href });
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

    // ---- 1. sessions shape ---------------------------------------------------
    const sessionsRes = await fetchBounded(`${base}/api/sessions`);
    if (sessionsRes.status !== 200) {
      fail(`GET /api/sessions -> ${sessionsRes.status} (expected 200)`);
    } else {
      const body = await sessionsRes.json();
      if (!Array.isArray(body?.sessions) || body.sessions.length === 0) {
        fail("GET /api/sessions body has no non-empty sessions array");
      } else {
        log(`GET /api/sessions -> 200, ${body.sessions.length} session(s), ${body.sessions[0].id}`);
      }
    }

    // ---- 2. every GET interaction resolves (exact-match path+query) ----------
    const interactions = pactGetInteractions(base);
    log(`contract: ${interactions.length} GET interaction(s) to resolve`);
    for (const { description, url } of interactions) {
      const res = await fetchBounded(url);
      if (res.status !== 200) {
        fail(`${description} -> HTTP ${res.status} (expected 200)`);
        continue;
      }
      try {
        await res.json();
        log(`ok   ${description} -> 200 JSON`);
      } catch {
        fail(`${description} -> 200 but body is not JSON`);
      }
    }

    // ---- 3. CORS ---------------------------------------------------------------
    const corsRes = await fetchBounded(`${base}/api/sessions`, {
      headers: { Origin: "http://localhost:6006" },
    });
    const acao = corsRes.headers.get("access-control-allow-origin");
    if (acao !== "*") {
      fail(`CORS: access-control-allow-origin is ${JSON.stringify(acao)} (expected *)`);
    } else {
      log("CORS: access-control-allow-origin: * present");
    }

    // ---- 4. exact-match semantics: unmatched -> 404 -----------------------------
    const miss = await fetchBounded(`${base}/api/definitely-not-in-contract`);
    if (miss.status !== 404) {
      fail(`unmatched request -> ${miss.status} (expected 404 — stub must be exact-match)`);
    } else {
      log("unmatched request -> 404 (exact-match semantics)");
    }
  } catch (e) {
    fail(`unexpected error: ${e.message}`);
  } finally {
    // ---- kill and verify no orphans ---------------------------------------------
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
    console.error(`\nstub-smoke: FAILED (${failures} check(s))`);
    process.exit(1);
  }
  console.log("\nstub-smoke: OK — contract served with recorded semantics");
  process.exit(0);
}

main();
