#!/usr/bin/env node
/**
 * pact-stub-server — serves pacts/*.json over HTTP via the Pact standalone
 * stub (Rust core, ships with @pact-foundation/pact-cli).
 *
 * Why standalone over @pact-foundation/pact's in-process `stubServer()`:
 * the Rust core is the same engine the verifier uses, so request matching is
 * authoritative — exact path + query per recorded interaction (e.g. the
 * machine-specific `/api/files/Users/.../AGENTS.md?type=read`). This is the
 * same binary scripts/pact-validate.mjs already spawns for its parse probe
 * (findRealPactBin), so resolution is proven. CORS is enabled via `--cors`
 * (responds to OPTIONS and returns access-control-allow-origin: *).
 *
 * Runnable standalone:  npm run pact:stub
 * Spawnable by scripts: stdout line "stub ready on :<port>" signals the stub
 * is listening; SIGTERM/SIGINT terminate the stub child and the process exits
 * 0 AFTER the child has fully exited (no orphaned stub processes). If the stub
 * exits before becoming ready (bad PACT_DIR, busy port, …) the process exits
 * 1 promptly — it never hangs.
 *
 * Env: STUB_PORT (default 8090), PACT_DIR (default pacts/).
 */
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { findRealPactBin } from "./lib/pact-validate-core.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const PORT = Number(process.env.STUB_PORT ?? 8090);
const pactsDir = path.resolve(ROOT, process.env.PACT_DIR ?? "pacts");

const bin = findRealPactBin(ROOT);
const stub = spawn(bin, ["stub", "--dir", pactsDir, "--port", String(PORT), "--cors"], {
  stdio: ["ignore", "pipe", "pipe"],
});

let stdout = "";
let stderr = "";
let ready = false;
let childExited = false;
let shuttingDown = false;
let killTimer = null;

stub.stdout.on("data", (d) => {
  stdout += d;
  process.stdout.write(d);
});
stub.stderr.on("data", (d) => {
  stderr += d;
  process.stderr.write(d);
});

// Readiness = the Rust core's own "Server started on port <port>" log line
// (only our child can emit it — no foreign-stub false positives). Bails as soon
// as the child exits: the exit handler owns the verdict, and letting the event
// loop drain (exitCode, no process.exit()) flushes buffered error output.
const checkReady = () => {
  if (ready || childExited) return;
  if (/Server started on port (\d+)/.test(stdout)) {
    ready = true;
    console.log(`stub ready on :${PORT}`);
  } else {
    setTimeout(checkReady, 100);
  }
};
checkReady();

const shutdown = (signal) => {
  if (shuttingDown) return;
  shuttingDown = true;
  try {
    stub.kill(signal);
  } catch {}
  // Hard-kill fallback if the stub ignores the signal.
  killTimer = setTimeout(() => {
    try {
      stub.kill("SIGKILL");
    } catch {}
  }, 2000);
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

stub.on("exit", (code, signal) => {
  childExited = true; // stops the checkReady timer chain (B1: no hang)
  if (killTimer) clearTimeout(killTimer);
  if (shuttingDown) {
    process.exitCode = 0; // child exited on our signal — clean shutdown
    return;
  }
  console.error(
    `pact-stub-server: stub exited unexpectedly (code ${code}, signal ${signal}) — contract unservable`,
  );
  console.error(stdout);
  console.error(stderr);
  process.exitCode = 1; // natural drain — the last checkReady tick sees childExited
});
