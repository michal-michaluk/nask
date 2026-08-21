#!/usr/bin/env node
/**
 * sb-smoke — T5 gate check (spec: docs/specs/ui-quality-gates.md, G5 + Phase 3
 * T5): prove every Storybook story LOADS against the pact stub with ZERO
 * console/page errors.
 *
 * Flow:
 *   1. serves the built storybook-static/ (scripts/serve-static.mjs),
 *   2. starts the pact stub on :8090 (scripts/pact-stub-server.mjs — serves
 *      pacts/*.json, exact-match semantics, CORS),
 *   3. enumerates every story id from storybook-static/index.json,
 *   4. visits each `iframe.html?id=<id>&viewMode=story` in Playwright chromium
 *      (viewport from the story's parameters.viewport.defaultViewport when
 *      set), collecting console errors, pageerrors and HTTP responses >= 400,
 *   5. FAILS a story on: any pageerror, any JS console.error, or any network
 *      failure (4xx/5xx) NOT declared in the story's
 *      parameters.pact.allowed404 (exact-match pact stub intentionally 404s
 *      unrecorded interactions — see the FileExplorer story),
 *   6. prints a per-story result table, exits 0 only when all stories are OK,
 *   7. always tears down both servers + browser (SIGTERM, waits for exit,
 *      verifies ports are released — no orphans).
 *
 * All waits are bounded; a broken stub/static server fails fast.
 * Run after `npm run sb:build` (or `npm run sb:dev` for a live 6006/8090 pair
 * is NOT supported — the gate uses the static build).
 *
 * Env: STUB_PORT (default 8090), STATIC_PORT (default 6007), SB_SMOKE_TIMEOUT_MS
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const log = (m) => console.log(`[sb-smoke] ${m}`);
const FAIL_MSG = "Failed to load resource";
const SETTLE_MS = Number(process.env.SB_SMOKE_TIMEOUT_MS ?? 1200);

/** Pick a free TCP port on 127.0.0.1 (avoids clashes with a live stub/static). */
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

/** Wait for a ready line containing `marker` on server.stdout (bounded). */
async function waitForReady(server, marker, timeoutMs = 30_000) {
  const rl = readline.createInterface({ input: server.stdout });
  try {
    return await new Promise((resolve) => {
      const timer = setTimeout(() => resolve(null), timeoutMs);
      rl.on("line", (line) => {
        if (line.includes(marker)) {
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

/** SIGTERM the server, wait bounded (5s), escalate to SIGKILL; never hangs. */
async function stopServer(server) {
  if (server.exitCode !== null) return server.exitCode;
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

/** All story ids from storybook-static/index.json. */
function storyIdsFromIndex(indexPath) {
  if (!fs.existsSync(indexPath)) {
    throw new Error(`storybook-static/index.json missing — run \`npm run sb:build\` first`);
  }
  const index = JSON.parse(fs.readFileSync(indexPath, "utf8"));
  const ids = Object.keys(index.entries ?? {}).filter((id) => {
    const entry = index.entries[id];
    return entry.type === "story" || entry.importPath !== undefined;
  });
  if (ids.length === 0) {
    throw new Error("storybook-static/index.json contains no story entries — run `npm run sb:build` first");
  }
  return { index, ids };
}

/** Normalize a request URL for matching: pathname + sorted decoded query. */
function normalizeUrl(rawUrl) {
  const parsed = new URL(rawUrl);
  const query = [...parsed.searchParams.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join("&");
  return query ? `${parsed.pathname}?${query}` : parsed.pathname;
}

const VIEWPORT_SIZES = {
  mobile1: { width: 320, height: 568 },
  mobile2: { width: 414, height: 896 },
  tablet: { width: 834, height: 1112 },
  desktop: { width: 1280, height: 800 },
  "desktop-default": { width: 1280, height: 800 },
};

// Storybook 10 strips custom parameters from storybook-static/index.json, so
// per-story smoke metadata (viewport + expected unmatched-request 404s) lives
// here. It mirrors the `parameters` declared in each story file (e.g.
// components/FileExplorer.stories.tsx declares the same allowed404) — keep the
// two in sync. `allowed404` entries are URL prefixes (pathname + decoded
// query) of requests the exact-match pact stub intentionally cannot serve
// because the contract records no such interaction.
const STORY_META = {
  "shell-appshell--mobile": { viewport: "mobile1" },
  "files-fileexplorer--default": {
    allowed404: [
      "/api/files/Users/michal/workspace/bottega-ai-mind?type=list",
      "/api/git/status?cwd=/Users/michal/workspace/bottega-ai-mind",
    ],
  },
  "files-fileexplorer--changes-panel-expanded": {
    allowed404: [
      "/api/files/Users/michal/workspace/bottega-ai-mind?type=list",
      "/api/git/status?cwd=/Users/michal/workspace/bottega-ai-mind",
    ],
  },
};

async function checkStory(browser, id, base) {
  const meta = STORY_META[id] ?? {};
  const allowed404 = Array.isArray(meta.allowed404) ? meta.allowed404.map(String) : [];
  const viewport = VIEWPORT_SIZES[meta.viewport] ?? VIEWPORT_SIZES["desktop-default"];

  const page = await browser.newPage({ viewport });
  const consoleErrors = [];
  const pageErrors = [];
  const badResponses = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => pageErrors.push(String(err)));
  page.on("response", (res) => {
    if (res.status() >= 400) badResponses.push(res.url());
  });

  const url = `${base}/iframe.html?id=${encodeURIComponent(id)}&viewMode=story`;
  try {
    await page.goto(url, { waitUntil: "networkidle", timeout: 30_000 });
    // Settle window: let late async fetches (session list, running-state poll,
    // stubbed reads) resolve and any resulting console output surface.
    await page.waitForTimeout(SETTLE_MS);
  } catch (err) {
    pageErrors.push(`goto failed: ${err instanceof Error ? err.message : String(err)}`);
  }
  await page.close();

  const networkFailures = badResponses.map(normalizeUrl);
  const blocked404 = networkFailures.filter((normalized) => (
    !allowed404.some((pattern) => normalized.startsWith(pattern))
  ));
  const jsConsoleErrors = consoleErrors.filter((text) => !text.startsWith(FAIL_MSG));
  // Every network failure produces a "Failed to load resource" console entry;
  // count the generic ones so the table shows the total error surface.
  const resourceConsoleErrors = consoleErrors.filter((text) => text.startsWith(FAIL_MSG));

  const problems = [];
  if (pageErrors.length > 0) problems.push(`${pageErrors.length} page error(s)`);
  if (jsConsoleErrors.length > 0) {
    problems.push(`${jsConsoleErrors.length} JS console error(s): ${jsConsoleErrors[0].slice(0, 120)}`);
  }
  if (blocked404.length > 0) {
    problems.push(`${blocked404.length} undeclared network failure(s): ${blocked404[0]}`);
  }

  return {
    id,
    viewport: `${viewport.width}x${viewport.height}`,
    allowed404,
    networkFailures,
    resourceConsoleErrors: resourceConsoleErrors.length,
    jsConsoleErrors,
    pageErrors,
    problems,
  };
}

async function main() {
  let index;
  try {
    ({ index } = storyIdsFromIndex(path.join(ROOT, "storybook-static", "index.json")));
  } catch (e) {
    console.error(`[sb-smoke] ${e.message}`);
    process.exit(1);
  }
  const ids = Object.keys(index.entries).filter((id) => index.entries[id].type === "story");
  log(`${ids.length} story(ies) found in storybook-static/index.json`);

  const stubPort = Number(process.env.STUB_PORT ?? 8090);
  const staticPort = Number(process.env.STATIC_PORT ?? (await freePort()));
  const stubServer = spawn(process.execPath, ["scripts/pact-stub-server.mjs"], {
    cwd: ROOT,
    env: { ...process.env, STUB_PORT: String(stubPort) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const staticServer = spawn(process.execPath, ["scripts/serve-static.mjs"], {
    cwd: ROOT,
    env: { ...process.env, STATIC_PORT: String(staticPort) },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let browser;
  let failures = 0;
  const results = [];
  try {
    const stubReady = await waitForReady(stubServer, `stub ready on :${stubPort}`);
    if (!stubReady) throw new Error(`pact stub did not become ready on :${stubPort}`);
    log(`stub up: ${stubReady}`);
    const staticReady = await waitForReady(staticServer, `static server ready on :${staticPort}`);
    if (!staticReady) throw new Error(`static server did not become ready on :${staticPort}`);
    log(`static up: ${staticReady}`);

    browser = await chromium.launch();
    const base = `http://127.0.0.1:${staticPort}`;

    for (const id of ids) {
      const result = await checkStory(browser, id, base);
      results.push(result);
      if (result.problems.length > 0) {
        failures += 1;
        log(`FAIL ${id} — ${result.problems.join("; ")}`);
      } else {
        log(`ok   ${id}`);
      }
    }
  } catch (e) {
    failures += 1;
    console.error(`[sb-smoke] unexpected error: ${e instanceof Error ? e.stack : e}`);
  } finally {
    if (browser) await browser.close().catch(() => {});
    const staticCode = await stopServer(staticServer);
    const stubCode = await stopServer(stubServer);
    log(`static server exited with code ${staticCode}`);
    log(`stub server exited with code ${stubCode}`);
    if (staticCode !== 0) failures += 1;
    if (stubCode !== 0) failures += 1;
    if (!(await portClosed(staticPort))) {
      failures += 1;
      log(`FAIL port :${staticPort} still open after shutdown — orphaned static server`);
    }
    if (!(await portClosed(stubPort))) {
      failures += 1;
      log(`FAIL port :${stubPort} still open after shutdown — orphaned stub`);
    }
  }

  // ── per-story result table ────────────────────────────────────────────────
  console.log("\nstory results:");
  console.log(
    ["story", "viewport", "status", "console.err", "page.err", "4xx/5xx", "declared-404"].join("\t"),
  );
  for (const r of results) {
    console.log(
      [
        r.id,
        r.viewport,
        r.problems.length === 0 ? "OK" : "FAIL",
        r.jsConsoleErrors.length + r.resourceConsoleErrors,
        r.pageErrors.length,
        r.networkFailures.length,
        r.allowed404.length,
      ].join("\t"),
    );
  }

  if (failures > 0) {
    console.error(`\nsb-smoke: FAILED (${failures} check(s))`);
    process.exit(1);
  }
  console.log("\nsb-smoke: OK — all stories load with zero console/page errors");
  process.exit(0);
}

main();
