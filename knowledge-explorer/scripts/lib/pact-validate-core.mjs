// Shared pact-file validation used by scripts/pact-validate.mjs (CLI/gate) and
// scripts/capture-contract.mjs (post-capture self-check).
//
// Why this exists: `pact validate` is NOT shipped by pact-cli 18.1.1's Rust
// core binary (subcommands: broker/pactflow/mock/stub/verifier/plugin only —
// see docs/specs/ui-quality-gates.md G8, T2 finding). The authoritative
// structural check available with the installed toolchain is the stub server,
// which loads pact files with the same Rust parser the verifier uses. So the
// gate = structural validation (here) + a Rust-core parse probe (below).
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";

const require = createRequire(import.meta.url);

/**
 * Resolve the REAL Rust-core pact binary (the standalone one from pact-cli's
 * platform package). We must NOT spawn `node_modules/.bin/pact` here: that is
 * now the validate shim (scripts/install-pact-shim.mjs), and SIGTERM against
 * the shim would orphan its spawnSync'd standalone child.
 */
export function findRealPactBin(repoRoot) {
  const modPath = path.join(repoRoot, "node_modules", "@pact-foundation", "pact-cli", "src", "pact-standalone.js");
  try {
    const { standalone } = require(modPath);
    return standalone().pactFullPath;
  } catch {
    // fallback: platform-agnostic common location
    return path.join(repoRoot, "node_modules", "@pact-foundation", "pact-cli", "standalone", "pact");
  }
}

/** Pick a free TCP port on 127.0.0.1 (ephemeral, avoids fixed-port clashes). */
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

/**
 * Structural validation of a parsed pact object. Returns a list of error
 * strings (empty = valid). Covers: top-level consumer/provider/spec version,
 * interaction request/response shape, and that every matchingRules path
 * resolves against its interaction body (Pact v3 `$.a[*].b` syntax).
 */
export function structuralErrors(pact) {
  const errors = [];
  if (!pact || typeof pact !== "object") return ["pact is not an object"];
  if (typeof pact.consumer?.name !== "string") errors.push("consumer.name missing");
  if (typeof pact.provider?.name !== "string") errors.push("provider.name missing");
  const spec = pact.metadata?.pactSpecification?.version;
  if (typeof spec !== "string" || !/^3\./.test(spec)) {
    errors.push(`metadata.pactSpecification.version is ${JSON.stringify(spec)} — expected 3.x`);
  }
  if (!Array.isArray(pact.interactions) || pact.interactions.length === 0) {
    errors.push("interactions missing or empty");
    return errors;
  }
  for (const [idx, i] of pact.interactions.entries()) {
    const tag = `interaction[${idx}]`;
    if (typeof i.description !== "string") errors.push(`${tag} missing description`);
    const method = i.request?.method;
    if (typeof method !== "string" || !/^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(method)) {
      errors.push(`${tag} "${i.description}": bad request method ${JSON.stringify(method)}`);
    }
    if (typeof i.request?.path !== "string" || !i.request.path.startsWith("/")) {
      errors.push(`${tag} "${i.description}": bad request path`);
    }
    const status = i.response?.status;
    if (!Number.isInteger(status) || status < 100 || status > 599) {
      errors.push(`${tag} "${i.description}": bad response status ${status}`);
    }
    if (i.response?.body === undefined) {
      errors.push(`${tag} "${i.description}": response body missing`);
    }
    const rules = i.response?.matchingRules?.body;
    if (rules) {
      if (typeof rules !== "object" || Array.isArray(rules)) {
        errors.push(`${tag} "${i.description}": matchingRules.body is not an object`);
        continue;
      }
      for (const [p, rule] of Object.entries(rules)) {
        if (!p.startsWith("$.")) {
          errors.push(`${tag} "${i.description}": matcher path "${p}" is not Pact v3 syntax (expected $.foo[*].bar)`);
          continue;
        }
        const matchers = rule?.matchers;
        if (!Array.isArray(matchers) || matchers.length === 0) {
          errors.push(`${tag} "${i.description}": matcher path "${p}" has no matchers`);
          continue;
        }
        for (const m of matchers) {
          if (typeof m.match !== "string") errors.push(`${tag} "${i.description}": matcher at "${p}" missing match type`);
        }
        if (!resolveJsonPath(i.response.body, p)) {
          errors.push(`${tag} "${i.description}": matcher path "${p}" does not resolve against the response body`);
        }
      }
    }
  }
  return errors;
}

/** Resolve a Pact v3 JSONPath (`$.a[*].b`, `$.a[1].b`) against a body value. */
function resolveJsonPath(body, p) {
  let cur = body;
  const parts = p.slice(2).split(".");
  for (const part of parts) {
    if (!cur || typeof cur !== "object") return false;
    const m = /^([^\[]*)(?:\[(\d+|\*)\])?$/.exec(part);
    if (!m) return false;
    const key = m[1];
    const idx = m[2];
    if (idx !== undefined) {
      if (!Array.isArray(cur[key])) return false;
      if (cur[key].length === 0) return false;
      const i = idx === "*" ? 0 : Number(idx);
      if (i >= cur[key].length) return false;
      cur = cur[key][i];
    } else {
      if (!(key in cur)) return false;
      cur = cur[key];
    }
  }
  return true;
}

/** Validate every *.json pact file in a directory; returns per-file results. */
export function validatePactDir(dir) {
  if (!fs.existsSync(dir)) return [{ file: dir, errors: ["directory does not exist"] }];
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
  if (files.length === 0) return [{ file: dir, errors: ["no *.json pact files found"] }];
  return files.map((file) => {
    const full = path.join(dir, file);
    let pact;
    try {
      pact = JSON.parse(fs.readFileSync(full, "utf8"));
    } catch (e) {
      return { file, errors: [`not valid JSON: ${e.message}`] };
    }
    return { file, errors: structuralErrors(pact) };
  });
}

/**
 * Rust-core parse probe: start `pact stub --dir <dir>` on an ephemeral port,
 * wait for the stub's own "Server started on port <port>" log (proves the
 * responder is OUR child — no foreign-stub false results), require the
 * "Loaded N pacts (M total interactions)" line with M >= 1, then probe an
 * endpoint. Kills the child in all paths. Rejects on malformed/unloadable
 * contracts (the stub fails to start or serves nothing).
 */
export async function rustParseProbe(dir, { repoRoot, timeoutMs = 20_000 } = {}) {
  const port = await freePort();
  const bin = findRealPactBin(repoRoot);
  const started = Date.now();
  return await new Promise((resolve, reject) => {
    const stub = spawn(bin, ["stub", "--dir", dir, "--port", String(port)], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    let killed = false;

    const killChild = () => {
      if (killed) return;
      killed = true;
      try {
        stub.kill("SIGTERM");
      } catch {}
      // SIGKILL fallback in case the stub ignores SIGTERM
      setTimeout(() => {
        try {
          stub.kill("SIGKILL");
        } catch {}
      }, 1000);
    };

    const finish = (fn, ...args) => {
      if (settled) return;
      settled = true;
      killChild();
      fn(...args);
    };

    stub.stdout.on("data", (d) => (stdout += d));
    stub.stderr.on("data", (d) => (stderr += d));

    const timer = setTimeout(() => {
      finish(reject, new Error(`rust parse probe timed out after ${timeoutMs}ms\n${stdout}\n${stderr}`));
    }, timeoutMs);

    stub.on("exit", (code) => {
      if (settled) return;
      if (code !== 0 && code !== null) {
        finish(reject, new Error(`rust parse probe failed: stub exited ${code} while loading pacts — contract invalid\n${stdout}\n${stderr}`));
      } else {
        finish(reject, new Error(`rust parse probe failed: stub exited before serving (code ${code})\n${stdout}\n${stderr}`));
      }
    });

    const check = async () => {
      if (settled) return;
      const served = /Server started on port (\d+)/.exec(stdout);
      if (!served) {
        if (Date.now() - started > timeoutMs) return;
        setTimeout(check, 250);
        return;
      }
      // The log proves OUR child bound the port — a foreign process cannot
      // fake this line. Now require the pact(s) to have been parsed.
      const loaded = /Loaded (\d+) pacts \((\d+) total interactions\)/.exec(stdout);
      const totalInteractions = loaded ? Number(loaded[2]) : 0;
      try {
        const res = await fetch(`http://127.0.0.1:${port}/api/sessions`, {
          signal: AbortSignal.timeout(3000),
        });
        if (totalInteractions < 1) {
          finish(reject, new Error(`rust parse probe: pact parsed but has 0 total interactions\n${stdout}\n${stderr}`));
          return;
        }
        if (res.status !== 200 && res.status !== 404) {
          finish(reject, new Error(`rust parse probe: stub answered HTTP ${res.status} on /api/sessions\n${stdout}\n${stderr}`));
          return;
        }
        finish(resolve, {
          port,
          loadedPacts: loaded ? Number(loaded[1]) : 0,
          totalInteractions,
          servedStatus: res.status,
        });
      } catch {
        setTimeout(check, 250);
      }
    };
    check();
  });
}
