#!/usr/bin/env node
/**
 * pact-validate — deterministic validation of the committed pact files
 * (gate G8, docs/specs/ui-quality-gates.md; T2 finding: `pact validate` is not
 * shipped by pact-cli 18.1.1's Rust core, so this is the working equivalent).
 *
 * Usage: node scripts/pact-validate.mjs [dir...]
 *   (default dir: pacts/)
 *
 * For every *.json file in the dir(s):
 *   1. structural validation (JSON parse, Pact v3 shape, consumer/provider,
 *      interaction request/response, matchingRules paths resolve against bodies)
 *   2. Rust-core parse probe — `pact stub --dir <dir>` on an ephemeral port,
 *      requires the stub's own "Server started" log (responder is our child)
 *      and >= 1 loaded interaction.
 *
 * Exits 0 when every file is structurally valid and the Rust core loads the
 * contracts; exits 1 otherwise.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { rustParseProbe, validatePactDir } from "./lib/pact-validate-core.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const dirs = process.argv.slice(2).length > 0 ? process.argv.slice(2) : ["pacts"];
const log = (msg) => console.log(`[pact-validate] ${msg}`);

let failed = false;

// ---- 1. structural validation ---------------------------------------------
for (const dir of dirs) {
  const results = validatePactDir(path.resolve(ROOT, dir));
  for (const { file, errors } of results) {
    if (errors.length === 0) {
      log(`ok   ${path.relative(ROOT, path.join(dir, path.basename(file)))} — structurally valid`);
    } else {
      failed = true;
      log(`FAIL ${path.relative(ROOT, path.join(dir, path.basename(file)))}:`);
      for (const e of errors) log(`     - ${e}`);
    }
  }
}

// ---- 2. Rust-core parse probe ----------------------------------------------
if (!failed) {
  for (const dir of dirs) {
    const abs = path.resolve(ROOT, dir);
    try {
      const r = await rustParseProbe(abs, { repoRoot: ROOT });
      log(`ok   Rust core parsed ${abs} (${r.loadedPacts} pact(s), ${r.totalInteractions} interaction(s); probe /api/sessions -> ${r.servedStatus})`);
    } catch (e) {
      failed = true;
      log(`FAIL Rust core could not parse ${abs}: ${e.message.split("\n")[0]}`);
    }
  }
}

if (failed) {
  console.error("\npact-validate: FAILED");
  process.exit(1);
}
console.log("\npact-validate: OK — all pact files structurally valid and parseable by the Rust core");
process.exit(0);
