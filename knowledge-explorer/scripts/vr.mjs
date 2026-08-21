#!/usr/bin/env node
/**
 * vr — T7 gate check (spec: docs/specs/ui-quality-gates.md, G7 + Phase 4 T7):
 * deterministic visual-regression gate. Every Storybook story is screenshotted
 * in Playwright chromium and compared pixel-by-pixel (pixelmatch) against the
 * committed baselines in test/visual/baselines/.
 *
 * Determinism policy (Clarification Decisions — O2):
 *   - baselines are generated and diffed in CI (linux, pinned Playwright
 *     browser); locally `vr --update` writes/overwrites baselines;
 *   - fixed viewport per story (story-declared viewport, else desktop
 *     1280x800 — Storybook 10 strips parameters from index.json, so the
 *     per-story viewport map lives here, mirrored from each story file),
 *   - stub data, never live pi: the pact stub on :8090 serves pacts/*.json,
 *   - prefers-reduced-motion: reduce at the context level + a CSS kill-switch
 *     that disables animation/transition on every element (the app itself
 *     also honors reduced-motion for its notice animation),
 *   - wait: networkidle + document.fonts.ready + a fixed settle window,
 *   - viewport-sized capture (no fullPage): page heights stay bounded and
 *     height-independent, so a story whose height varies between runs cannot
 *     change the captured pixels.
 *
 * Threshold: per-story diff RATIO (changed pixels / total pixels) must stay
 * under VR_DIFF_RATIO (default 0.0015 = 0.15%). pixelmatch's per-pixel YIQ
 * threshold stays at its default 0.1 (a pixel differs only when its color
 * distance exceeds 10%). The 0.15% ratio default was chosen after measuring
 * inter-run stability (max observed jitter is ~0.0x% — see the T7 issues log
 * in docs/specs/ui-quality-gates.md); a genuine content change is far larger.
 *
 * Flow:
 *   1. starts the pact stub on :8090 (scripts/pact-stub-server.mjs),
 *   2. serves the built storybook-static/ (scripts/serve-static.mjs),
 *   3. enumerates every story id from storybook-static/index.json,
 *   4. visits each `iframe.html?id=<id>&viewMode=story`, settles, and
 *      screenshots to test/visual/current/<storyId>.png,
 *   5. `--update`: copies every captured screenshot to
 *      test/visual/baselines/<storyId>.png (exit 0; a story that could not be
 *      captured is an integrity failure and still fails the run),
 *   6. default mode: pixelmatch vs test/visual/baselines/<storyId>.png;
 *      a story above the ratio threshold — or with NO baseline — fails;
 *      failing stories get test/visual/diff/<storyId>.png (red-channel diff),
 *   7. prints a per-story table (story → diff ratio → diff png path),
 *   8. exits 0 only when every story is within threshold (or updated),
 *   9. always tears down browser + both servers (SIGTERM, waits for exit,
 *      verifies ports are released — no orphans).
 *
 * All waits are bounded; a broken stub/static server fails fast.
 * Run after `npm run sb:build` (the gate uses the static build).
 *
 * Env: STUB_PORT (default 8090), STATIC_PORT (default free),
 *      VR_SETTLE_MS (default 2000), VR_DIFF_RATIO (default 0.0015)
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const log = (m) => console.log(`[vr] ${m}`);

const SETTLE_MS = Number(process.env.VR_SETTLE_MS ?? 2000);
const DIFF_RATIO_MAX = Number(process.env.VR_DIFF_RATIO ?? 0.0015);

const CURRENT_DIR = path.join(ROOT, "test", "visual", "current");
const BASELINE_DIR = path.join(ROOT, "test", "visual", "baselines");
const DIFF_DIR = path.join(ROOT, "test", "visual", "diff");

/**
 * Belt-and-braces animation/transition kill-switch, injected into the story
 * page after load (the app already honors prefers-reduced-motion for its own
 * infinite animation; this also snaps any mid-flight transition to its final
 * state so the captured frame is the settled one).
 */
const ANIMATION_KILL_CSS = [
  "*, *::before, *::after {",
  "  animation: none !important;",
  "  animation-delay: 0s !important;",
  "  animation-duration: 0s !important;",
  "  transition: none !important;",
  "  transition-delay: 0s !important;",
  "}",
].join("\n");

/** Storybook viewport sizes (mirrors .storybook/preview conventions). */
const VIEWPORT_SIZES = {
  mobile1: { width: 320, height: 568 },
  mobile2: { width: 414, height: 896 },
  tablet: { width: 834, height: 1112 },
  desktop: { width: 1280, height: 800 },
  "desktop-default": { width: 1280, height: 800 },
};

// Storybook 10 strips custom parameters from storybook-static/index.json, so
// the per-story viewport metadata lives here, mirrored from the `parameters`
// declared in each story file (e.g. components/AppShell.stories.tsx declares
// viewport.defaultViewport "mobile1") — keep the two in sync.
const STORY_META = {
  "shell-appshell--mobile": { viewport: "mobile1" },
};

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
 * Capture one story: navigate to its iframe URL (the story IS the page),
 * settle deterministically, screenshot the fixed viewport.
 * Returns { id, viewport, png } or throws on capture failure.
 */
async function captureStory(browser, id, base) {
  const meta = STORY_META[id] ?? {};
  const viewport = VIEWPORT_SIZES[meta.viewport] ?? VIEWPORT_SIZES["desktop-default"];
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 1, // pixel-perfect 1x capture — deterministic across machines
    reducedMotion: "reduce", // prefers-reduced-motion: reduce
  });
  const page = await context.newPage();
  const url = `${base}/iframe.html?id=${encodeURIComponent(id)}&viewMode=story`;
  try {
    await page.goto(url, { waitUntil: "networkidle", timeout: 30_000 });
    // Kill CSS animations/transitions before settling (snaps to final state).
    await page.addStyleTag({ content: ANIMATION_KILL_CSS });
    // Block until webfonts are loaded — a late font swap is the classic
    // first-vs-second-run visual diff.
    await page.evaluate(() => document.fonts.ready);
    // Fixed settle window: lets late async fetches (session list, running-state
    // poll, stubbed reads) resolve and any transition snap to its end state.
    await page.waitForTimeout(SETTLE_MS);
    const png = await page.screenshot({ type: "png" });
    return { id, viewport: `${viewport.width}x${viewport.height}`, png };
  } finally {
    await context.close().catch(() => {});
  }
}

/**
 * pixelmatch comparison. `threshold` here is pixelmatch's per-pixel YIQ color
 * distance (default 0.1, kept explicit); the returned `ratio` (changed pixels
 * / total pixels) is what the gate evaluates against DIFF_RATIO_MAX.
 */
function comparePngs(baseline, current) {
  const img1 = PNG.sync.read(baseline);
  const img2 = PNG.sync.read(current);
  if (img1.width !== img2.width || img1.height !== img2.height) {
    return {
      mismatch: true,
      reason: `size mismatch: baseline ${img1.width}x${img1.height}, current ${img2.width}x${img2.height}`,
    };
  }
  const diff = new PNG({ width: img1.width, height: img1.height });
  const changed = pixelmatch(img1.data, img2.data, diff.data, img1.width, img1.height, {
    threshold: 0.1,
  });
  return {
    mismatch: false,
    width: img1.width,
    height: img1.height,
    changed,
    ratio: changed / (img1.width * img1.height),
    diffPng: PNG.sync.write(diff),
  };
}

async function main() {
  const update = process.argv.slice(2).includes("--update");

  let ids;
  try {
    ({ ids } = storyIdsFromIndex(path.join(ROOT, "storybook-static", "index.json")));
  } catch (e) {
    console.error(`[vr] ${e.message}`);
    process.exit(1);
  }
  log(`${ids.length} story(ies) found in storybook-static/index.json (mode: ${update ? "update" : "compare"})`);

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
  const results = []; // { id, viewport, ok, ratio?, diffPath?, reason?, updated? }
  try {
    const stubReady = await waitForReady(stubServer, `stub ready on :${stubPort}`);
    if (!stubReady) throw new Error(`pact stub did not become ready on :${stubPort}`);
    log(`stub up: ${stubReady}`);
    const staticReady = await waitForReady(staticServer, `static server ready on :${staticPort}`);
    if (!staticReady) throw new Error(`static server did not become ready on :${staticPort}`);
    log(`static up: ${staticReady}`);

    browser = await chromium.launch();
    const base = `http://127.0.0.1:${staticPort}`;

    fs.mkdirSync(CURRENT_DIR, { recursive: true });
    fs.mkdirSync(BASELINE_DIR, { recursive: true });
    fs.mkdirSync(DIFF_DIR, { recursive: true });

    for (const id of ids) {
      let captured;
      try {
        captured = await captureStory(browser, id, base);
      } catch (e) {
        results.push({
          id,
          ok: false,
          reason: `capture failed: ${e instanceof Error ? e.message : String(e)}`,
        });
        log(`FAIL ${id} — capture failed`);
        continue;
      }
      const currentPath = path.join(CURRENT_DIR, `${id}.png`);
      fs.writeFileSync(currentPath, captured.png);
      log(`captured ${id} (${captured.viewport})`);

      if (update) {
        fs.writeFileSync(path.join(BASELINE_DIR, `${id}.png`), captured.png);
        results.push({ id, ok: true, updated: true, viewport: captured.viewport });
        log(`updated baseline ${id}`);
        continue;
      }

      const baselinePath = path.join(BASELINE_DIR, `${id}.png`);
      if (!fs.existsSync(baselinePath)) {
        results.push({
          id,
          ok: false,
          reason: `no baseline (run \`npm run vr -- --update\` first)`,
        });
        log(`FAIL ${id} — no baseline`);
        continue;
      }
      const cmp = comparePngs(fs.readFileSync(baselinePath), captured.png);
      if (cmp.mismatch) {
        results.push({ id, ok: false, reason: cmp.reason, viewport: captured.viewport });
        log(`FAIL ${id} — ${cmp.reason}`);
        continue;
      }
      if (cmp.ratio > DIFF_RATIO_MAX) {
        const diffPath = path.join(DIFF_DIR, `${id}.png`);
        fs.writeFileSync(diffPath, cmp.diffPng);
        results.push({
          id,
          ok: false,
          ratio: cmp.ratio,
          diffPath: path.relative(ROOT, diffPath),
          viewport: captured.viewport,
        });
        log(`FAIL ${id} — diff ratio ${(cmp.ratio * 100).toFixed(3)}% > ${(DIFF_RATIO_MAX * 100).toFixed(2)}%`);
        continue;
      }
      results.push({ id, ok: true, ratio: cmp.ratio, viewport: captured.viewport });
      log(`ok   ${id} — diff ratio ${(cmp.ratio * 100).toFixed(4)}%`);
    }
  } catch (e) {
    infraFailure = e instanceof Error ? e.message : String(e);
    console.error(`[vr] unexpected error: ${e instanceof Error ? e.stack : e}`);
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

  // ── per-story table + summary ─────────────────────────────────────────────
  const passed = results.filter((r) => r.ok).length;
  const failed = results.filter((r) => !r.ok).length;
  const updated = results.filter((r) => r.updated).length;
  const maxRatio = results.reduce((m, r) => (r.ratio !== undefined ? Math.max(m, r.ratio) : m), 0);

  console.log("\nstory results:");
  console.log(["story", "viewport", "status", "diff-ratio", "artifact"].join("\t"));
  for (const r of results) {
    const status = r.updated ? "UPDATED" : r.ok ? "OK" : "FAIL";
    const ratio = r.ratio !== undefined ? `${(r.ratio * 100).toFixed(4)}%` : "-";
    const artifact = r.diffPath ?? (r.updated ? path.join("test", "visual", "baselines", `${r.id}.png`) : r.reason ?? "-");
    console.log([r.id, r.viewport ?? "-", status, ratio, artifact].join("\t"));
  }

  // ── exit logic ───────────────────────────────────────────────────────────
  let exitCode = 0;
  if (infraFailure) {
    console.error(`\nvr: FAILED (${infraFailure})`);
    exitCode = 1;
  } else if (update) {
    const failedCount = results.filter((r) => !r.ok).length;
    if (failedCount > 0) {
      console.error(`\nvr: FAILED — ${failedCount} story(ies) could not be captured; no baseline written for them:`);
      for (const r of results.filter((x) => !x.ok)) console.error(`  - ${r.id}: ${r.reason}`);
      exitCode = 1;
    } else {
      console.log(
        `\nvr: OK (--update) — ${updated}/${ids.length} baseline(s) written to ${path.relative(ROOT, BASELINE_DIR)}`,
      );
    }
  } else if (failed > 0) {
    console.error(
      `\nvr: FAILED — ${failed}/${ids.length} story(ies) outside ${(DIFF_RATIO_MAX * 100).toFixed(2)}% diff-ratio threshold; ` +
        `diff images in ${path.relative(ROOT, DIFF_DIR)}`,
    );
    for (const r of results.filter((x) => !x.ok)) {
      console.error(`  - ${r.id}: ${r.reason ?? `${(r.ratio * 100).toFixed(3)}% (${r.diffPath})`}`);
    }
    exitCode = 1;
  } else {
    console.log(
      `\nvr: OK — ${passed}/${ids.length} story(ies) within ${(DIFF_RATIO_MAX * 100).toFixed(2)}% diff-ratio ` +
        `(max observed ${(maxRatio * 100).toFixed(4)}%)`,
    );
  }
  process.exit(exitCode);
}

main();
