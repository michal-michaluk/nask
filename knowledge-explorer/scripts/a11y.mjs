#!/usr/bin/env node
/**
 * a11y — T6 gate check (spec: docs/specs/ui-quality-gates.md, G6 + Phase 4 T6):
 * deterministic axe accessibility scan over every Storybook story.
 *
 * Policy (Clarification Decisions — O1): the gate REPORTS violations, it does
 * NOT fix them. The default run always exits 0 and writes `a11y-report.json`
 * (the O1 review input); `--strict` exits 1 when any violation is found.
 *
 * Flow:
 *   1. starts the pact stub on :8090 (scripts/pact-stub-server.mjs — serves
 *      pacts/*.json, exact-match semantics, CORS),
 *   2. serves the built storybook-static/ (scripts/serve-static.mjs),
 *   3. enumerates every story id from storybook-static/index.json,
 *   4. visits each `iframe.html?id=<id>&viewMode=story` in Playwright chromium
 *      (the story page IS the page — no cross-frame context, so axe scans the
 *      story DOM directly),
 *   5. runs @axe-core/playwright AxeBuilder on the page with an explicit,
 *      pinned tag set (see TAGS below) and records per-story violations:
 *      rule id, impact, description, help URL, node count, first violating
 *      selectors,
 *   6. writes `a11y-report.json`:
 *      { generatedAt, strict, tags, totalStories, storiesWithViolations,
 *        totalViolations, totalNodes, scanErrors, byRule, stories },
 *   7. prints a dense per-story summary table + top rules,
 *   8. exits 0 by default (report generated); `--strict` exits 1 when
 *      violations exist. A story that cannot be loaded/analyzed is a gate
 *      integrity failure (incomplete report) and fails BOTH modes.
 *   9. always tears down browser + both servers (SIGTERM, waits for exit,
 *      verifies ports are released — no orphans).
 *
 * NOTE: the report records the mode that produced it (`strict` field). A
 * `--strict` run overwrites a11y-report.json with strict:true — if the file is
 * being committed as O1 evidence, re-run the default mode afterwards so the
 * committed artifact reflects the default gate.
 *
 * All waits are bounded; a broken stub/static server fails fast.
 * Run after `npm run sb:build` (the gate uses the static build).
 *
 * Env: STUB_PORT (default 8090), STATIC_PORT (default 6007),
 *      A11Y_SETTLE_MS (default 1500)
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { AxeBuilder } from "@axe-core/playwright";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const log = (m) => console.log(`[a11y] ${m}`);
const SETTLE_MS = Number(process.env.A11Y_SETTLE_MS ?? 1500);
const REPORT_PATH = path.join(ROOT, "a11y-report.json");

/**
 * Pinned axe tag set (spec Phase 4 T6: "check the AxeBuilder defaults and set
 * explicitly withTags([...])"). In axe-core 4.13.0 the unpinned default
 * evaluates the SAME rule set (wcag22aa-tagged rules such as target-size are
 * enabled:false by default), but the explicit pin makes the gate deterministic
 * across axe-core upgrades that may enable wcag22aa rules by default. Changing
 * this set changes the report — keep in sync with the spec.
 */
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"];
// All stories are scanned at one fixed viewport. Deterministic by design; the
// pinned tags contain no viewport-dependent rules, so shell-appshell--mobile is
// scanned at desktop size too (responsive-only a11y defects are out of scope).
const VIEWPORT_DESKTOP = { width: 1280, height: 800 };
const MAX_TARGETS_PER_VIOLATION = 5;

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

/** All story ids from storybook-static/index.json (single filter: type story). */
function storyIdsFromIndex(indexPath) {
  if (!fs.existsSync(indexPath)) {
    throw new Error(`storybook-static/index.json missing — run \`npm run sb:build\` first`);
  }
  const index = JSON.parse(fs.readFileSync(indexPath, "utf8"));
  const ids = Object.keys(index.entries ?? {}).filter((id) => index.entries[id].type === "story");
  if (ids.length === 0) {
    throw new Error("storybook-static/index.json contains no story entries — run `npm run sb:build` first");
  }
  return { index, ids };
}

/**
 * Scan one story: navigate to its iframe URL (the story IS the page, so axe
 * analyzes the story DOM directly — no cross-frame context), settle, run axe.
 * Returns { id, violations, error? }.
 */
async function scanStory(browser, id, base) {
  const context = await browser.newContext({ viewport: VIEWPORT_DESKTOP });
  const page = await context.newPage();
  const entry = { id, violations: [] };
  const url = `${base}/iframe.html?id=${encodeURIComponent(id)}&viewMode=story`;
  try {
    await page.goto(url, { waitUntil: "networkidle", timeout: 30_000 });
    // Settle window: let late async fetches (session list, running-state poll,
    // stubbed reads) resolve so the story is fully rendered before the scan.
    await page.waitForTimeout(SETTLE_MS);
    const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    entry.violations = results.violations.map((v) => ({
      id: v.id,
      impact: v.impact ?? null,
      description: v.description,
      helpUrl: v.helpUrl,
      nodes: v.nodes.length,
      // First violating selectors per node (frame-chain targets joined).
      targets: v.nodes.slice(0, MAX_TARGETS_PER_VIOLATION).map((n) => n.target.join(" ")),
    }));
  } catch (err) {
    entry.error = err instanceof Error ? err.message : String(err);
  } finally {
    await context.close().catch(() => {});
  }
  return entry;
}

async function main() {
  const strict = process.argv.slice(2).includes("--strict");

  let ids;
  try {
    ({ ids } = storyIdsFromIndex(path.join(ROOT, "storybook-static", "index.json")));
  } catch (e) {
    console.error(`[a11y] ${e.message}`);
    process.exit(1);
  }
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
  let infraFailure = null;
  const entries = [];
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
      const entry = await scanStory(browser, id, base);
      entries.push(entry);
      const verdict = entry.error ? "ERROR" : entry.violations.length > 0 ? `${entry.violations.length} violation(s)` : "clean";
      log(`scan ${id} — ${verdict}`);
    }
  } catch (e) {
    infraFailure = e instanceof Error ? e.message : String(e);
    console.error(`[a11y] unexpected error: ${e instanceof Error ? e.stack : e}`);
  } finally {
    if (browser) await browser.close().catch(() => {});
    const staticCode = await stopServer(staticServer);
    const stubCode = await stopServer(stubServer);
    log(`static server exited with code ${staticCode}`);
    log(`stub server exited with code ${stubCode}`);
    if (staticCode !== 0) infraFailure = `static server exited ${staticCode}`;
    if (stubCode !== 0) infraFailure = `stub server exited ${stubCode}`;
    if (!(await portClosed(staticPort))) {
      infraFailure = `port :${staticPort} still open after shutdown — orphaned static server`;
      log(`FAIL ${infraFailure}`);
    }
    if (!(await portClosed(stubPort))) {
      infraFailure = `port :${stubPort} still open after shutdown — orphaned stub`;
      log(`FAIL ${infraFailure}`);
    }
  }

  // ── aggregate report ─────────────────────────────────────────────────────
  const byRule = {};
  let totalViolations = 0;
  let totalNodes = 0;
  let storiesWithViolations = 0;
  const scanErrors = [];
  for (const entry of entries) {
    if (entry.error) {
      scanErrors.push({ id: entry.id, error: entry.error });
      continue;
    }
    if (entry.violations.length > 0) storiesWithViolations += 1;
    for (const v of entry.violations) {
      totalViolations += 1;
      totalNodes += v.nodes;
      const rule = (byRule[v.id] ??= {
        count: 0,
        impact: v.impact,
        description: v.description,
        helpUrl: v.helpUrl,
        stories: [],
      });
      rule.count += 1;
      if (!rule.stories.includes(entry.id)) rule.stories.push(entry.id);
    }
  }

  const report = {
    generatedAt: new Date().toISOString(),
    strict,
    tags: TAGS,
    totalStories: entries.length,
    storiesWithViolations,
    totalViolations,
    totalNodes,
    scanErrors,
    byRule,
    stories: entries.map(({ id, violations, error }) => ({ id, violations, ...(error ? { error } : {}) })),
  };

  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
  fs.writeFileSync(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`);
  log(`report written to ${path.relative(ROOT, REPORT_PATH)}`);

  // ── dense summary table ──────────────────────────────────────────────────
  console.log("\nstory a11y results (violations / top rule ids):");
  for (const entry of entries) {
    const topRules = [...new Set(entry.violations.map((v) => v.id))].slice(0, 3).join(",");
    console.log(`${entry.id}\t${entry.error ? "ERROR" : entry.violations.length}\t${topRules || "-"}`);
  }
  if (Object.keys(byRule).length > 0) {
    console.log("\ntop rules by violation count:");
    const top = Object.entries(byRule).sort(([, a], [, b]) => b.count - a.count).slice(0, 5);
    for (const [ruleId, r] of top) {
      console.log(`${ruleId}\t${r.count}\t${r.impact}\t${r.stories.join(",")}`);
    }
  }

  // ── exit logic ───────────────────────────────────────────────────────────
  let exitCode = 0;
  if (infraFailure) {
    console.error(`\na11y: FAILED (${infraFailure})`);
    exitCode = 1;
  } else if (scanErrors.length > 0) {
    console.error(`\na11y: FAILED — ${scanErrors.length} story(ies) could not be scanned (report incomplete):`);
    for (const { id, error } of scanErrors) console.error(`  - ${id}: ${error}`);
    exitCode = 1;
  } else if (strict && totalViolations > 0) {
    console.error(`\na11y: FAILED (--strict) — ${totalViolations} violation(s) across ${storiesWithViolations} story(ies); see ${path.relative(ROOT, REPORT_PATH)}`);
    exitCode = 1;
  } else {
    const mode = strict ? "(--strict) " : "";
    console.log(`\na11y: OK ${mode}— ${entries.length} story(ies) scanned, ${storiesWithViolations} with violations, ${totalViolations} total violation(s); report: ${path.relative(ROOT, REPORT_PATH)}`);
  }
  process.exit(exitCode);
}

main();
