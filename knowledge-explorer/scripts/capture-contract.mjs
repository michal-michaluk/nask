#!/usr/bin/env node
/**
 * T2 capture-contract — generate `pacts/pi-web-ui-api.json` + `test/pact/fixtures/*.json`
 * from REAL API responses of the running Pi Web app.
 *
 * Spec: docs/specs/ui-quality-gates.md (Phase 2 T2, decisions C2/C3, gate G8).
 *
 * What this script does:
 *   1. starts `npm run dev` (Next.js 16, 127.0.0.1:30141) as a detached child,
 *   2. waits until http://127.0.0.1:30141/ returns 200 (timeout 90s),
 *   3. captures the REST scope endpoints:
 *        GET /api/sessions
 *        GET /api/sessions/{id}         (1-2 real ids from the list)
 *        GET /api/files/[...path]       (type=read, a real allowed file)
 *        GET /api/models                (?cwd=)
 *        GET /api/agent/running
 *        GET /api/home
 *        GET /api/skills                (?cwd=)
 *        GET /api/worktrees             (?cwd=)
 *   4. writes raw responses to test/pact/fixtures/*.json (pre-distillation, for review),
 *   5. C3-distills oversized payloads (sessions <= 3, messages <= 2, file content
 *      snippet, map keys capped, long strings truncated — see LIMITS),
 *   6. C2-converts volatile fields to pattern+example matchers (`like`/`eachLike`,
 *      Pact v3 matchingRules) keeping captured example values in the body,
 *   7. writes pacts/pi-web-ui-api.json (consumer pi-web-ui, provider pi-web-api),
 *   8. self-validates the pact with the Rust core parser via the stub server
 *      (`pact validate` is not shipped by pact-cli 18.1.1 — see issues log),
 *   9. always kills the dev server process group it started (finally block).
 *
 * Exit code 0 on success, 1 on any failure (after cleanup).
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const HOST = "127.0.0.1";
const PORT = Number(process.env.PI_WEB_PORT ?? 30141);
const BASE_URL = `http://${HOST}:${PORT}`;
const READY_TIMEOUT_MS = 90_000; // Next dev first-compile can be slow
const FETCH_TIMEOUT_MS = 120_000; // /api/sessions scans 200+ jsonl + git per cwd

// Shared pact validation (structural + Rust-core parse probe on an ephemeral port)
import { rustParseProbe } from "./lib/pact-validate-core.mjs";

const PACTS_DIR = path.join(ROOT, "pacts");
const PACT_PATH = path.join(PACTS_DIR, "pi-web-ui-api.json");
const FIXTURES_DIR = path.join(ROOT, "test", "pact", "fixtures");

const CONSUMER = "pi-web-ui";
const PROVIDER = "pi-web-api";

// ---- C3 distillation limits (documented; see issues log) -----------------
const LIMITS = {
  sessions: 3, // session list rows
  messages: 2, // messages + parallel entryIds per session detail
  treeChildren: 2, // children per tree node (recursive)
  messageBlocks: 8, // content blocks per message
  modelList: 3, // modelList rows
  mapKeys: 5, // keys kept in models/thinkingLevels/thinkingLevelMaps/thinkingLevelPins maps
  skills: 3, // skills rows
  worktrees: 3, // worktree rows
  fileSnippetChars: 1500, // /api/files content snippet
  messageTextChars: 2000, // any string under context.messages[*]
  maxStringChars: 4000, // any other string
};

const log = (msg) => console.log(`[capture] ${msg}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// Dev server lifecycle
// ---------------------------------------------------------------------------
let child = null;

function startDevServer() {
  log(`starting dev server: npm run dev (${BASE_URL})`);
  // detached: true -> own process group, so `kill(-pid)` reaps npm + next + next-server.
  child = spawn("npm", ["run", "dev"], {
    cwd: ROOT,
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, FORCE_COLOR: "0" },
  });
  child.stdout.on("data", (d) => process.env.CAPTURE_VERBOSE && process.stdout.write(d));
  child.stderr.on("data", (d) => process.env.CAPTURE_VERBOSE && process.stderr.write(d));
}

async function stopDevServer() {
  if (!child) return;
  const pid = child.pid;
  log(`stopping dev server (pid ${pid})`);
  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    /* already gone */
  }
  const exited = await Promise.race([
    new Promise((resolve) => child.once("exit", () => resolve(true))),
    sleep(8000).then(() => false),
  ]);
  if (!exited) {
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
      /* already gone */
    }
  }
  child = null;
  await sleep(500); // let the port drain
}

async function isPortAlreadyServed() {
  try {
    const res = await fetch(BASE_URL + "/", { signal: AbortSignal.timeout(3000) });
    return res.status === 200;
  } catch {
    return false;
  }
}

async function waitForReady() {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  let lastStatus = "no response";
  while (Date.now() < deadline) {
    try {
      const res = await fetch(BASE_URL + "/", { signal: AbortSignal.timeout(5000) });
      if (res.status === 200) {
        log("dev server ready");
        return;
      }
      lastStatus = `HTTP ${res.status}`;
    } catch (e) {
      lastStatus = String(e?.cause?.code ?? e.message);
    }
    await sleep(1000);
  }
  throw new Error(`dev server not ready after ${READY_TIMEOUT_MS / 1000}s (last: ${lastStatus})`);
}

// ---------------------------------------------------------------------------
// Capture plumbing
// ---------------------------------------------------------------------------
async function fetchJson(url, { retries = 2 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: { Accept: "application/json" },
      });
      const text = await res.text();
      let body;
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
      if (res.status >= 500 && attempt < retries) {
        await sleep(1500);
        continue;
      }
      return { status: res.status, body, text };
    } catch (e) {
      lastErr = e;
      if (attempt < retries) await sleep(1500);
    }
  }
  throw lastErr ?? new Error(`request failed: ${url}`);
}

async function capture({ label, pathname, query }) {
  const url = new URL(pathname, BASE_URL);
  if (query) {
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  }
  const { status, body } = await fetchJson(url.toString());
  log(`${status}  ${url.pathname}${url.search || ""}`);
  if (status !== 200) {
    throw new Error(`${label}: unexpected HTTP ${status}: ${JSON.stringify(body).slice(0, 300)}`);
  }
  return { label, pathname, query, status, body };
}

function writeFixture(name, data) {
  const file = path.join(FIXTURES_DIR, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
  log(`fixture  ${path.relative(ROOT, file)} (${fs.statSync(file).size} bytes)`);
}

// ---------------------------------------------------------------------------
// C3 distillation — trim oversized payloads to a readable minimal contract.
// Keeps shapes valid; body stays the real captured data, just smaller.
// ---------------------------------------------------------------------------
const ARRAY_CAPS = [
  { re: /^sessions$/, cap: LIMITS.sessions },
  { re: /^context\.messages$/, cap: LIMITS.messages },
  { re: /^context\.entryIds$/, cap: LIMITS.messages }, // parallel to messages
  { re: /^context\.messages\[\d+\]\.content$/, cap: LIMITS.messageBlocks },
  { re: /^modelList$/, cap: LIMITS.modelList },
  { re: /^skills$/, cap: LIMITS.skills },
  { re: /^worktrees$/, cap: LIMITS.worktrees },
  { re: /\.children$/, cap: LIMITS.treeChildren }, // tree children (recursive)
  { re: /\.compressedEntryIds$/, cap: 12 }, // tree node compaction-id lists can be 100+ long
];

const MAP_KEY_CAPS = [
  { re: /^models$/, cap: LIMITS.mapKeys },
  { re: /^thinkingLevels$/, cap: LIMITS.mapKeys },
  { re: /^thinkingLevelMaps$/, cap: LIMITS.mapKeys },
  { re: /^thinkingLevelPins$/, cap: LIMITS.mapKeys },
];

function stringCapFor(p) {
  if (p === "content") return LIMITS.fileSnippetChars; // /api/files content
  if (p.includes("context.messages")) return LIMITS.messageTextChars;
  return LIMITS.maxStringChars;
}

function distill(value, p = "$") {
  if (typeof value === "string") {
    const cap = stringCapFor(p);
    return value.length > cap ? value.slice(0, cap) + "\n…[truncated by capture-contract (C3)]" : value;
  }
  if (Array.isArray(value)) {
    const capRule = ARRAY_CAPS.find((r) => r.re.test(p));
    const arr = capRule ? value.slice(0, capRule.cap) : value;
    return arr.map((v, i) => distill(v, `${p}[${i}]`));
  }
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      const cp = p === "$" ? k : `${p}.${k}`;
      const mapRule = MAP_KEY_CAPS.find((r) => r.re.test(cp));
      if (mapRule && v && typeof v === "object" && !Array.isArray(v)) {
        out[k] = Object.fromEntries(
          Object.entries(v)
            .slice(0, mapRule.cap)
            .map(([ek, ev]) => [ek, distill(ev, `${cp}.${ek}`)]),
        );
      } else {
        out[k] = distill(v, cp);
      }
    }
    return out;
  }
  return value;
}

/**
 * Normalize array elements to the intersection of their keys so that an
 * `eachLike` template (element [0]) is a key-subset of every other element —
 * otherwise optional fields (name, parentSessionId, worktreeBranch, ...) would
 * make provider verification fail for elements that lack them. Realism is
 * preserved: the kept keys are exactly the ones every captured row shares.
 * (Raw, un-normalized data stays in test/pact/fixtures/.)
 */
function normalizeToIntersection(arr) {
  if (!Array.isArray(arr) || arr.length === 0) return arr;
  const keySets = arr.map((o) =>
    o && typeof o === "object" && !Array.isArray(o) ? Object.keys(o) : [],
  );
  const intersection = keySets.reduce((a, b) => a.filter((k) => b.includes(k)));
  return arr.map((o) =>
    o && typeof o === "object" && !Array.isArray(o)
      ? Object.fromEntries(intersection.map((k) => [k, o[k]]))
      : o,
  );
}

// ---------------------------------------------------------------------------
// C2 — pattern+example matchers (Pact v3 matchingRules)
// Volatile fields (timestamps, ids, counts, modelId/provider, names) become
// `like` (match:type); length-varying arrays become `eachLike` with the
// captured example values kept in the body. Booleans stay exact (stable).
// ---------------------------------------------------------------------------
function matcherBuilder() {
  const rules = {};
  const like = (p) => {
    rules[p] = { combine: "AND", matchers: [{ match: "type" }] };
  };
  const eachLike = (p, min) => {
    rules[p] = { combine: "AND", matchers: [{ match: "type", min }] };
  };
  return { rules, like, eachLike };
}

function sessionsMatchers(body) {
  const { rules, like, eachLike } = matcherBuilder();
  const sessions = body.sessions ?? [];
  eachLike("$.sessions", sessions.length > 0 ? 1 : 0);
  if (sessions.length > 0) {
    const first = sessions[0];
    // elements are key-intersection-normalized, so these keys are universal
    for (const key of [
      "id", "path", "cwd", "created", "modified", "messageCount",
      "firstMessage", "name", "parentSessionId", "projectRoot", "projectKey", "worktreeBranch",
    ]) {
      if (key in first && typeof first[key] !== "boolean") like(`$.sessions[*].${key}`);
    }
  }
  const running = body.runningSessionIds ?? [];
  eachLike("$.runningSessionIds", running.length > 0 ? 1 : 0);
  return rules;
}

function sessionDetailMatchers(body) {
  const { rules, like, eachLike } = matcherBuilder();
  like("$.sessionId");
  like("$.filePath");
  like("$.info"); // recursive: id/created/modified/messageCount/name/... type-matched
  if (body.leafId != null) like("$.leafId");
  like("$.tree"); // recursive: tree ids/timestamps/labels type-matched
  like("$.context.thinkingLevel");
  if (body.context?.model) like("$.context.model"); // {provider, modelId}
  const messages = body.context?.messages ?? [];
  const entryIds = body.context?.entryIds ?? [];
  eachLike("$.context.entryIds", entryIds.length > 0 ? 1 : 0);
  if (messages.length > 0) {
    // messages are heterogeneous (user/assistant/toolResult/...) — no eachLike
    // on the array itself (length fixed by distillation); only universal fields.
    const universal = messages
      .map((m) => (m && typeof m === "object" ? Object.keys(m) : []))
      .reduce((a, b) => a.filter((k) => b.includes(k)));
    for (const key of universal) {
      if (key === "role") continue; // stable enum — keep exact
      if (typeof messages[0][key] === "boolean") continue; // booleans exact
      like(`$.context.messages[*].${key}`);
    }
    // non-universal volatile fields (token counts, cost, modelId/provider,
    // stop reasons) get index-specific matchers — C2 wants them type-matched,
    // but a [*] rule would break elements that lack the field.
    for (const [idx, m] of messages.entries()) {
      for (const key of ["usage", "model", "provider", "api", "responseId", "stopReason", "rawStopReason"]) {
        if (m && typeof m === "object" && key in m) like(`$.context.messages[${idx}].${key}`);
      }
    }
  }
  like("$.totalActiveMs");
  return rules;
}

function filesMatchers() {
  const { rules, like } = matcherBuilder();
  like("$.content");
  like("$.language");
  like("$.size");
  return rules;
}

function modelsMatchers(body) {
  const { rules, like, eachLike } = matcherBuilder();
  like("$.models"); // provider:id -> name map
  const modelList = body.modelList ?? [];
  eachLike("$.modelList", modelList.length > 0 ? 1 : 0);
  if (modelList.length > 0) {
    for (const key of ["id", "name", "provider"]) like(`$.modelList[*].${key}`);
  }
  if (body.defaultModel) like("$.defaultModel"); // {provider, modelId} | null
  like("$.thinkingLevels");
  like("$.thinkingLevelMaps");
  like("$.thinkingLevelPins");
  if (body.modelScopeWarnings) {
    eachLike("$.modelScopeWarnings", body.modelScopeWarnings.length > 0 ? 1 : 0);
  }
  return rules;
}

function runningMatchers(body) {
  const { rules, eachLike } = matcherBuilder();
  const running = body.runningSessionIds ?? [];
  eachLike("$.runningSessionIds", running.length > 0 ? 1 : 0);
  return rules;
}

function homeMatchers() {
  const { rules, like } = matcherBuilder();
  like("$.home");
  return rules;
}

function skillsMatchers(body) {
  const { rules, like, eachLike } = matcherBuilder();
  const skills = body.skills ?? [];
  eachLike("$.skills", skills.length > 0 ? 1 : 0);
  if (skills.length > 0) {
    const first = skills[0]; // key-intersection-normalized
    for (const key of ["name", "description", "filePath", "baseDir"]) {
      if (key in first) like(`$.skills[*].${key}`);
    }
    if ("sourceInfo" in first) like("$.skills[*].sourceInfo");
    if ("install" in first) like("$.skills[*].install");
  }
  const diagnostics = body.diagnostics ?? [];
  eachLike("$.diagnostics", diagnostics.length > 0 ? 1 : 0);
  return rules; // projectResourcesLoaded boolean stays exact
}

function worktreesMatchers(body) {
  const { rules, like, eachLike } = matcherBuilder();
  like("$.projectRoot");
  like("$.projectKey");
  // isGit / isTopLevel booleans stay exact
  if (body.currentWorktreePath != null) like("$.currentWorktreePath");
  const worktrees = body.worktrees ?? [];
  eachLike("$.worktrees", worktrees.length > 0 ? 1 : 0);
  if (worktrees.length > 0) {
    const first = worktrees[0]; // key-intersection-normalized
    if ("path" in first) like("$.worktrees[*].path");
    if ("branch" in first && first.branch != null) like("$.worktrees[*].branch");
    // isMain boolean stays exact
  }
  return rules;
}

// ---------------------------------------------------------------------------
// Pact assembly
// ---------------------------------------------------------------------------
function makeInteraction(description, request, responseBody, matchingRules) {
  const requestJson = { method: request.method, path: request.path };
  if (request.query) requestJson.query = request.query;
  return {
    description,
    request: requestJson,
    response: {
      status: 200,
      headers: { "Content-Type": "application/json" },
      body: responseBody,
      matchingRules: { body: matchingRules },
    },
  };
}

// query: { key: "value" } -> Pact v3 { key: [value] }
function queryFor(query) {
  return Object.fromEntries(Object.entries(query).map(([k, v]) => [k, [v]]));
}

function countMatchers(pact) {
  let n = 0;
  for (const i of pact.interactions) {
    const rules = i.response?.matchingRules?.body ?? {};
    for (const [p, rule] of Object.entries(rules)) {
      for (const m of rule.matchers ?? []) if (m.match === "type") n++;
    }
  }
  return n;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main() {
  let startedServer = false;
  const issues = [];
  try {
    fs.mkdirSync(PACTS_DIR, { recursive: true });
    // Prune the fixtures dir first so stale artifacts (e.g. session-*.json from
    // an earlier capture with different ids) never accumulate (review P3).
    fs.rmSync(FIXTURES_DIR, { recursive: true, force: true });
    fs.mkdirSync(FIXTURES_DIR, { recursive: true });

    // --- 1. dev server -----------------------------------------------------
    if (await isPortAlreadyServed()) {
      log(`WARN: ${BASE_URL} already serving — reusing it (will NOT kill it)`);
    } else {
      startDevServer();
      startedServer = true;
      await waitForReady();
    }

    // --- 2. capture --------------------------------------------------------
    const sessionsCapture = await capture({ label: "sessions", pathname: "/api/sessions" });
    const sessionsBody = sessionsCapture.body;
    const allSessions = Array.isArray(sessionsBody?.sessions) ? sessionsBody.sessions : [];
    if (allSessions.length === 0) {
      issues.push("GET /api/sessions returned zero sessions — interaction written with empty array (C3 empty-case)");
    }
    writeFixture("sessions.json", sessionsBody);
    log(`captured ${allSessions.length} sessions`);

    // resolve a cwd allowed by /api/files,/api/models,/api/skills,/api/worktrees
    const cwdCandidates = [
      process.cwd(),
      ...allSessions.map((s) => s?.cwd).filter(Boolean),
      ...allSessions.map((s) => s?.projectRoot).filter(Boolean),
    ];
    const cwd = cwdCandidates.find((c) => {
      try {
        return fs.existsSync(c);
      } catch {
        return false;
      }
    });
    if (!cwd) throw new Error("no existing cwd found to authorize /api/models,/api/skills,/api/worktrees");
    log(`using cwd: ${cwd}`);

    // session details (1-2 real ids)
    const detailIds = allSessions.slice(0, 2).map((s) => s?.id).filter(Boolean);
    const sessionDetails = [];
    for (const id of detailIds) {
      const c = await capture({ label: `session ${id}`, pathname: `/api/sessions/${encodeURIComponent(id)}` });
      sessionDetails.push(c);
      writeFixture(`session-${String(id).slice(0, 8)}.json`, c.body);
    }
    if (sessionDetails.length === 0) {
      issues.push("no session ids captured — GET /api/sessions/{id} interactions omitted");
    }

    // files: read a real file inside an allowed root (session cwd / project root)
    const fileRoot =
      allSessions.map((s) => s?.projectRoot || s?.cwd).find((p) => p && fs.existsSync(p)) ||
      process.cwd();
    const fileRel = fileRoot === path.parse(fileRoot).root ? "AGENTS.md" : fileRoot.replace(/^\//, "");
    const fileCandidates = ["AGENTS.md", "package.json", "README.md"];
    let fileCapture = null;
    for (const name of fileCandidates) {
      const filePath = `${fileRel}/${name}`;
      try {
        const c = await capture({
          label: `file ${name}`,
          pathname: `/api/files/${filePath}`,
          query: { type: "read" },
        });
        fileCapture = c;
        log(`file captured: ${filePath}`);
        break;
      } catch (e) {
        log(`file candidate ${filePath} failed: ${e.message.split("\n")[0]}`);
      }
    }
    if (!fileCapture) {
      issues.push("no allowed file could be read — /api/files interaction omitted");
    } else {
      writeFixture("files-read.json", fileCapture.body);
    }

    const modelsCapture = await capture({ label: "models", pathname: "/api/models", query: { cwd } });
    writeFixture("models.json", modelsCapture.body);
    const runningCapture = await capture({ label: "agent/running", pathname: "/api/agent/running" });
    writeFixture("agent-running.json", runningCapture.body);
    const homeCapture = await capture({ label: "home", pathname: "/api/home" });
    writeFixture("home.json", homeCapture.body);
    const skillsCapture = await capture({ label: "skills", pathname: "/api/skills", query: { cwd } });
    writeFixture("skills.json", skillsCapture.body);
    const worktreesCapture = await capture({ label: "worktrees", pathname: "/api/worktrees", query: { cwd } });
    writeFixture("worktrees.json", worktreesCapture.body);

    // --- 3. C3 distillation + C2 matchers ---------------------------------
    const interactions = [];

    // sessions — NOTE: body must run through distill() too (long firstMessage
    // strings are truncated; array already sliced to LIMITS.sessions).
    const distilledSessions = normalizeToIntersection(allSessions.slice(0, LIMITS.sessions));
    const sessionsInteractionBody = distill({
      sessions: distilledSessions,
      runningSessionIds: sessionsBody.runningSessionIds ?? [],
    });
    interactions.push(
      makeInteraction(
        "GET /api/sessions",
        { method: "GET", path: "/api/sessions" },
        sessionsInteractionBody,
        sessionsMatchers(sessionsInteractionBody),
      ),
    );

    // sessions/{id}
    for (const c of sessionDetails) {
      const body = distill(c.body);
      interactions.push(
        makeInteraction(
          `GET /api/sessions/${c.pathname.split("/").pop()}`,
          { method: "GET", path: c.pathname },
          body,
          sessionDetailMatchers(body),
        ),
      );
    }

    // files
    if (fileCapture) {
      const body = distill(fileCapture.body);
      interactions.push(
        makeInteraction(
          `GET ${fileCapture.pathname}?type=read`,
          { method: "GET", path: fileCapture.pathname, query: queryFor({ type: "read" }) },
          body,
          filesMatchers(),
        ),
      );
    }

    // models / agent/running / home / skills / worktrees
    const modelsBody = distill(modelsCapture.body);
    interactions.push(
      makeInteraction(`GET /api/models?cwd=${cwd}`, {
        method: "GET",
        path: "/api/models",
        query: queryFor({ cwd }),
      }, modelsBody, modelsMatchers(modelsBody)),
    );
    interactions.push(
      makeInteraction("GET /api/agent/running", { method: "GET", path: "/api/agent/running" },
        runningCapture.body, runningMatchers(runningCapture.body)),
    );
    interactions.push(
      makeInteraction("GET /api/home", { method: "GET", path: "/api/home" },
        homeCapture.body, homeMatchers()),
    );
    const skillsBody = distill(skillsCapture.body);
    interactions.push(
      makeInteraction(`GET /api/skills?cwd=${cwd}`, {
        method: "GET",
        path: "/api/skills",
        query: queryFor({ cwd }),
      }, skillsBody, skillsMatchers(skillsBody)),
    );
    const worktreesBody = distill(worktreesCapture.body);
    interactions.push(
      makeInteraction(`GET /api/worktrees?cwd=${cwd}`, {
        method: "GET",
        path: "/api/worktrees",
        query: queryFor({ cwd }),
      }, worktreesBody, worktreesMatchers(worktreesBody)),
    );

    interactions.sort((a, b) => a.description.localeCompare(b.description));

    const pact = {
      consumer: { name: CONSUMER },
      provider: { name: PROVIDER },
      interactions,
      metadata: {
        pactSpecification: { version: "3.0.0" },
        "pact-js": { version: "17.1.2" },
      },
    };
    fs.writeFileSync(PACT_PATH, JSON.stringify(pact, null, 2) + "\n");
    log(`wrote ${path.relative(ROOT, PACT_PATH)} (${interactions.length} interactions)`);

    // fixtures README (capture provenance + distillation notes) — plain text
    const readme = [
      "# pact fixtures — raw captured responses (T2 capture-contract)",
      "",
      `- captured: ${new Date().toISOString()}`,
      `- source: ${BASE_URL} (Pi Web dev server, Next.js 16)`,
      `- cwd used for /api/models,/api/skills,/api/worktrees: \`${cwd}\``,
      fileCapture ? `- file read: \`${fileCapture.pathname}?type=read\`` : "- file read: none",
      `- session detail ids: ${detailIds.join(", ") || "none"}`,
      "",
      "These files are the PRE-distillation responses. The contract",
      "`pacts/pi-web-ui-api.json` carries distilled bodies (C3) with",
      "pattern+example matchers (C2).",
      "",
    ].join("\n");
    fs.writeFileSync(path.join(FIXTURES_DIR, "README.md"), readme);
    log(`fixture  ${path.relative(ROOT, path.join(FIXTURES_DIR, "README.md"))}`);

    // --- 4. validate -------------------------------------------------------
    // Rust-core parse probe (shared lib; `pact validate` unavailable in the
    // installed pact-cli — see scripts/lib/pact-validate-core.mjs).
    const probe = await rustParseProbe(PACTS_DIR, { repoRoot: ROOT });
    log(`pact files parsed by the Rust core (stub probe: ${probe.loadedPacts} pact(s), ${probe.totalInteractions} interaction(s), /api/sessions -> ${probe.servedStatus})`);

    // --- 5. summary --------------------------------------------------------
    const matcherCount = countMatchers(pact);
    log("");
    log("=== capture summary ===");
    log(`interactions: ${interactions.length}`);
    log(`pattern+example matchers (match:type): ${matcherCount}`);
    log("endpoints:");
    for (const i of interactions) {
      log(`  ${i.description}  ->  ${i.response.status} (${i.request.method} ${i.request.path}${i.request.query ? "?" + Object.keys(i.request.query).join(",") : ""})`);
    }
    log("distillation (C3): sessions<=3, messages<=2, tree children<=2, modelList<=3, skills<=3, worktrees<=3, file content<=1500 chars, map keys<=5, strings<=4000");
    for (const issue of issues) log(`NOTE: ${issue}`);

    // --- 6. done -----------------------------------------------------------
    log("capture-contract OK");
  } finally {
    if (startedServer) await stopDevServer();
  }
}

for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(sig, async () => {
    await stopDevServer();
    process.exit(130);
  });
}

main().then(
  () => {
    process.exit(0);
  },
  (err) => {
    console.error(`[capture] FAILED: ${err.message}`);
    process.exit(1);
  },
);
