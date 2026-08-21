#!/usr/bin/env node
/**
 * assert-pact-scope — deterministic contract checks for `pacts/pi-web-ui-api.json`
 * (T2 capture-contract; docs/specs/ui-quality-gates.md Phase 2 T2 / gate G8).
 *
 * Asserts:
 *   1. consumer = "pi-web-ui", provider = "pi-web-api", spec version 3.x
 *   2. every endpoint from the spec REST scope has at least one interaction:
 *        GET /api/sessions
 *        GET /api/sessions/{id}
 *        GET /api/files/[...path]
 *        GET /api/models
 *        GET /api/agent/running
 *        GET /api/home
 *        GET /api/skills
 *        GET /api/worktrees
 *   3. every interaction is a 200 JSON response with a body
 *   4. >= 1 pattern+example matcher (`like`/`eachLike` => match:type) exists
 *      in matchingRules (decision C2)
 *   5. matcher rule paths use Pact v3 syntax ($.foo[*].bar)
 *
 * Exits 0 when all checks pass, 1 otherwise.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PACT_PATH = path.join(ROOT, "pacts", "pi-web-ui-api.json");

const CONSUMER = "pi-web-ui";
const PROVIDER = "pi-web-api";

// Spec REST scope (docs/specs/ui-quality-gates.md -> PACT REST contract scope)
const REQUIRED_ENDPOINTS = [
  { label: "GET /api/sessions", re: /^\/api\/sessions$/ },
  { label: "GET /api/sessions/{id}", re: /^\/api\/sessions\/[^/]+$/ },
  { label: "GET /api/files/[...path]", re: /^\/api\/files\/.+/ },
  { label: "GET /api/models", re: /^\/api\/models$/ },
  { label: "GET /api/agent/running", re: /^\/api\/agent\/running$/ },
  { label: "GET /api/home", re: /^\/api\/home$/ },
  { label: "GET /api/skills", re: /^\/api\/skills$/ },
  { label: "GET /api/worktrees", re: /^\/api\/worktrees$/ },
];

const errors = [];

function fail(msg) {
  errors.push(msg);
  console.error(`FAIL: ${msg}`);
}

// ---- 1. file + top-level shape ------------------------------------------
if (!fs.existsSync(PACT_PATH)) {
  console.error(`FAIL: ${PACT_PATH} does not exist — run: npm run pact:capture`);
  process.exit(1);
}
let pact;
try {
  pact = JSON.parse(fs.readFileSync(PACT_PATH, "utf8"));
} catch (e) {
  console.error(`FAIL: ${PACT_PATH} is not valid JSON: ${e.message}`);
  process.exit(1);
}

if (pact.consumer?.name !== CONSUMER) fail(`consumer is "${pact.consumer?.name}" — expected "${CONSUMER}"`);
if (pact.provider?.name !== PROVIDER) fail(`provider is "${pact.provider?.name}" — expected "${PROVIDER}"`);
const specVersion = pact.metadata?.pactSpecification?.version ?? "";
if (!/^3\./.test(specVersion)) fail(`pactSpecification.version is "${specVersion}" — expected 3.x`);
if (!Array.isArray(pact.interactions) || pact.interactions.length === 0) {
  fail("no interactions in pact file");
}

// ---- 2. endpoint coverage -------------------------------------------------
const interactions = pact.interactions ?? [];
for (const req of REQUIRED_ENDPOINTS) {
  const matches = interactions.filter((i) => req.re.test(i.request?.path ?? ""));
  if (matches.length === 0) {
    fail(`no interaction matches ${req.label}`);
  } else {
    console.log(`ok   ${req.label} (${matches.length} interaction${matches.length > 1 ? "s" : ""})`);
  }
}

// ---- 3. interaction shape -------------------------------------------------
for (const [idx, i] of interactions.entries()) {
  if (!i.description) fail(`interaction[${idx}] missing description`);
  if (i.request?.method !== "GET") fail(`interaction[${idx}] "${i.description}": expected GET request`);
  if (!i.request?.path?.startsWith("/")) fail(`interaction[${idx}] "${i.description}": bad path "${i.request?.path}"`);
  const status = i.response?.status;
  if (status !== 200) fail(`interaction[${idx}] "${i.description}": expected 200, got ${status}`);
  if (i.response?.body === undefined) fail(`interaction[${idx}] "${i.description}": missing response body`);
}

// ---- 4. pattern+example matchers (C2) --------------------------------------
let matcherCount = 0;
const matcherPaths = [];
for (const i of interactions) {
  const rules = i.response?.matchingRules?.body ?? {};
  for (const [p, rule] of Object.entries(rules)) {
    const ms = rule?.matchers ?? [];
    for (const m of ms) {
      if (m.match === "type") {
        matcherCount++;
        matcherPaths.push(`${i.description} :: ${p}`);
      }
    }
    if (ms.length > 0 && !/^\$\./.test(p)) {
      fail(`matcher path "${p}" in "${i.description}" is not Pact v3 syntax (expected $.foo[*].bar)`);
    }
  }
}
if (matcherCount < 1) {
  fail(`no pattern+example (like/eachLike) matchers found — expected >= 1 (C2)`);
} else {
  console.log(`ok   ${matcherCount} pattern+example matcher(s) across ${interactions.length} interactions`);
}

// ---- 5. distillation limits (C3) --------------------------------------------
// Guard the contract against silent bloat on a future re-capture: the limits
// below mirror scripts/capture-contract.mjs LIMITS (+ marker-string margin).
const C3 = {
  sessions: 3,
  messages: 2,
  entryIds: 2,
  modelList: 3,
  skills: 3,
  worktrees: 3,
  mapKeys: 5,
  treeChildren: 2,
  compressedEntryIds: 12,
  fileContentChars: 2000,
  maxStringChars: 5000,
};

function c3Violations(value, p = "$", out = []) {
  if (typeof value === "string") {
    if (p === "content" && value.length > C3.fileContentChars) {
      out.push(`${p}: string ${value.length} chars > ${C3.fileContentChars} (file content snippet)`);
    } else if (value.length > C3.maxStringChars) {
      out.push(`${p}: string ${value.length} chars > ${C3.maxStringChars}`);
    }
    return out;
  }
  if (Array.isArray(value)) {
    const caps = [
      [/^sessions$/, C3.sessions, "sessions"],
      [/^context\.messages$/, C3.messages, "context.messages"],
      [/^context\.entryIds$/, C3.entryIds, "context.entryIds"],
      [/^modelList$/, C3.modelList, "modelList"],
      [/^skills$/, C3.skills, "skills"],
      [/^worktrees$/, C3.worktrees, "worktrees"],
      [/\.children$/, C3.treeChildren, "tree children"],
      [/\.compressedEntryIds$/, C3.compressedEntryIds, "compressedEntryIds"],
    ];
    const cap = caps.find(([re]) => re.test(p));
    if (cap && value.length > cap[1]) out.push(`${p}: ${value.length} elements > ${cap[1]} (${cap[2]})`);
    for (const [i, v] of value.entries()) c3Violations(v, `${p}[${i}]`, out);
    return out;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      const cp = p === "$" ? k : `${p}.${k}`;
      const mapCaps = [/^models$/, /^thinkingLevels$/, /^thinkingLevelMaps$/, /^thinkingLevelPins$/];
      if (mapCaps.some((re) => re.test(cp)) && v && typeof v === "object" && !Array.isArray(v)) {
        if (Object.keys(v).length > C3.mapKeys) out.push(`${cp}: ${Object.keys(v).length} keys > ${C3.mapKeys}`);
      }
      c3Violations(v, cp, out);
    }
  }
  return out;
}

for (const i of interactions) {
  for (const v of c3Violations(i.response?.body)) fail(`C3 distillation limit exceeded in "${i.description}": ${v}`);
}
if (interactions.every((i) => c3Violations(i.response?.body).length === 0)) {
  console.log(`ok   C3 distillation limits hold across ${interactions.length} interactions`);
}

// ---- summary --------------------------------------------------------------
if (errors.length > 0) {
  console.error(`\nassert-pact-scope: ${errors.length} failure(s)`);
  process.exit(1);
}
console.log(`\nassert-pact-scope: OK — ${interactions.length} interactions, all spec endpoints covered, C2 matchers present`);
process.exit(0);
