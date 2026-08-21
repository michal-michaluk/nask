// G9 gate: provider-side verification of pacts/pi-web-ui-api.json.
//
// The provider is the REAL Next.js API route handlers (app/api/**/route.ts)
// served in-process by test/pact/route-server.mjs with the adapter layer
// mocked (test/pact/mocks/): lib/session-reader, lib/rpc-manager,
// lib/file-access, lib/worktree, models/skills services and the pi SDK are
// fixture-backed, so verification runs entirely on test data — no live pi, no
// reads under ~/.pi, no real filesystem data.
//
// The pact records no provider states; the default state ("all fixtures
// present") is primed before verification and the same setters are wired as
// Verifier stateHandlers so interactions can be grouped/parametrized later.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Verifier } from "@pact-foundation/pact";
import { startProviderServer } from "./route-server.mjs";

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
);
const PACT_FILE = path.join(ROOT, "pacts", "pi-web-ui-api.json");

// Provider states map (documented in test/pact/states/README.md). These are
// registered on the Verifier; the state-less pact exercises them through the
// default state primed below.
const PROVIDER_STATES = [
  "sessions exist",
  "session detail exists",
  "file exists",
  "models configured",
  "skills loaded",
  "no worktrees",
  "no running sessions",
  "home directory available",
];

test("pi-web-api route handlers satisfy pacts/pi-web-ui-api.json (mocked adapters)", async (t) => {
  const server = await startProviderServer();
  t.after(async () => {
    await server.close();
  });

  // The pact records no provider states, so every interaction runs against the
  // default "all fixtures present" state.
  server.setProviderState("default");

  const stateHandlers = {};
  for (const name of PROVIDER_STATES) {
    stateHandlers[name] = () => server.setProviderState(name);
  }

  const verifier = new Verifier({
    provider: "pi-web-api",
    providerBaseUrl: server.baseUrl,
    pactUrls: [PACT_FILE],
    stateHandlers,
    logLevel: "info",
    timeout: 60000,
  });

  const result = await verifier.verifyProvider();
  const failures = (result && result.errors) || [];
  assert.deepEqual(
    failures,
    [],
    `provider verification must have 0 failures (got ${failures.length})`,
  );

  // Env guard: no real fs data read may have reached the live pi config.
  server.assertNoLivePiReads();
});
