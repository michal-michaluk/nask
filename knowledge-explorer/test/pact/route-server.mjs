// Provider HTTP server for pact verification.
//
// Imports the REAL Next.js route handlers (app/api/**/route.ts) through jiti
// with an alias map that swaps the adapter modules (lib/session-reader,
// lib/file-access, lib/worktree, models/skills services, the pi SDK) for the
// fixture-backed mocks in test/pact/mocks/. The pact verifier (Rust core, via
// @pact-foundation/pact) talks to this server over HTTP; every interaction is
// answered by the real handler logic running on fixture data — no live pi, no
// real filesystem reads outside the committed fixtures.
import http from "node:http";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { registerHooks } from "node:module";

const HERE = path.dirname(fileURLToPath(import.meta.url)); // test/pact
const ROOT = path.resolve(HERE, "..", ".."); // example/
const MOCKS = path.join(HERE, "mocks");
const STATES = path.join(HERE, "states");

// Route handlers import the node builtins "fs" and "fs/promises" directly
// (the files route reads the requested file with fs.statSync/readFileSync, the
// models route stats the cwd with fs/promises.stat). Swap the bare specifiers
// for the fixture-aware proxies BEFORE any handler is imported, so contract
// paths are served from the in-memory fixture registry instead of the real
// filesystem. Only the bare specifiers are mapped (not node:fs or node:fs/*),
// keeping the rest of the process on the real modules.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "fs") {
      return {
        url: pathToFileURL(path.join(MOCKS, "fs-proxy.cjs")).href,
        shortCircuit: true,
      };
    }
    if (specifier === "fs/promises") {
      return {
        url: pathToFileURL(path.join(MOCKS, "fs-promises.cjs")).href,
        shortCircuit: true,
      };
    }
    return nextResolve(specifier, context);
  },
});

const require = createRequire(import.meta.url);
const { createJiti } = require("jiti");

// tsconfigPaths is disabled so the jiti alias map wins over tsconfig "@/*"
// path resolution (jiti tries tsconfig paths before aliases).
const jiti = createJiti(path.join(ROOT, "test/pact/route-server.mjs"), {
  tsconfigPaths: false,
  alias: {
    "@earendil-works/pi-coding-agent": path.join(MOCKS, "pi-coding-agent.mjs"),
    "@earendil-works/pi-ai": path.join(MOCKS, "pi-ai.mjs"),
    "@/lib/session-reader": path.join(MOCKS, "session-reader.mjs"),
    "@/lib/rpc-manager": path.join(MOCKS, "rpc-manager.mjs"),
    "@/lib/file-access": path.join(MOCKS, "file-access.mjs"),
    "@/lib/worktree": path.join(MOCKS, "worktree.mjs"),
    "@/lib/models-cache": path.join(MOCKS, "models-cache.mjs"),
    "@/lib/model-scope": path.join(MOCKS, "model-scope.mjs"),
    "@/lib/project-trust": path.join(MOCKS, "project-trust.mjs"),
    "@/lib/skills-service": path.join(MOCKS, "skills-service.mjs"),
    "@/lib/session-file-references": path.join(MOCKS, "session-file-references.mjs"),
    "@": ROOT,
  },
});

const handlers = {
  sessions: await jiti.import(path.join(ROOT, "app/api/sessions/route.ts")),
  sessionDetail: await jiti.import(
    path.join(ROOT, "app/api/sessions/[id]/route.ts"),
  ),
  files: await jiti.import(
    path.join(ROOT, "app/api/files/[...path]/route.ts"),
  ),
  models: await jiti.import(path.join(ROOT, "app/api/models/route.ts")),
  running: await jiti.import(
    path.join(ROOT, "app/api/agent/running/route.ts"),
  ),
  home: await jiti.import(path.join(ROOT, "app/api/home/route.ts")),
  skills: await jiti.import(path.join(ROOT, "app/api/skills/route.ts")),
  worktrees: await jiti.import(path.join(ROOT, "app/api/worktrees/route.ts")),
};
const { NextRequest } = await jiti.import("next/server");

// Shared fixture state (same jiti instance => same mock module instances).
const state = await jiti.import(path.join(MOCKS, "state.mjs"));

function readJson(rel) {
  return JSON.parse(readFileSync(path.join(STATES, rel), "utf8"));
}

// Derive the machine-recorded paths from the contract itself, so a re-capture
// on another machine only requires re-capturing the pact (fixture registration
// follows the recorded request paths instead of hardcoding them).
function contractRecordedPaths() {
  const pact = JSON.parse(
    readFileSync(path.join(ROOT, "pacts", "pi-web-ui-api.json"), "utf8"),
  );
  const cwds = new Set();
  let filesPath = null;
  for (const interaction of pact.interactions) {
    for (const value of interaction.request.query?.cwd ?? []) cwds.add(value);
    if (interaction.request.path.startsWith("/api/files/")) {
      filesPath = "/" + interaction.request.path.replace(/^\/api\/files\//, "");
    }
  }
  return { filesPath, cwds: [...cwds] };
}

state.configure({
  sessionsList: readJson("sessions-list.json"),
  sessionDetails: {
    "01a022a5-8b8b-7f97-ad01-c8988699b78b": readJson(
      "session-01a022a5-8b8b-7f97-ad01-c8988699b78b.json",
    ),
    "01a022af-ee87-7c0e-82ac-914a6a6d8cc8": readJson(
      "session-01a022af-ee87-7c0e-82ac-914a6a6d8cc8.json",
    ),
  },
  fileAgentsMd: readJson("file-agents-md.json"),
  models: readJson("models.json"),
  skills: readJson("skills.json"),
  worktrees: readJson("worktrees.json"),
  running: readJson("running.json"),
  home: readJson("home.json"),
  recordedPaths: contractRecordedPaths(),
});

// Map the pact's recorded request paths to the real route handlers.
function dispatch(method, rawUrl) {
  if (method !== "GET") return null;
  const u = new URL(rawUrl, "http://127.0.0.1");
  const p = u.pathname;

  if (p === "/api/sessions") {
    return () => handlers.sessions.GET(new Request(u));
  }
  const sessionMatch = p.match(/^\/api\/sessions\/([^/]+)$/);
  if (sessionMatch) {
    const id = decodeURIComponent(sessionMatch[1]);
    return () =>
      handlers.sessionDetail.GET(new Request(u), {
        params: Promise.resolve({ id }),
      });
  }
  const filesMatch = p.match(/^\/api\/files\/(.+)$/);
  if (filesMatch) {
    const segments = filesMatch[1].split("/").map(decodeURIComponent);
    return () =>
      handlers.files.GET(new NextRequest(u), {
        params: Promise.resolve({ path: segments }),
      });
  }
  if (p === "/api/models") {
    return () => handlers.models.GET(new Request(u));
  }
  if (p === "/api/agent/running") {
    return () => handlers.running.GET(new Request(u));
  }
  if (p === "/api/home") {
    return () => handlers.home.GET(new Request(u));
  }
  if (p === "/api/skills") {
    return () => handlers.skills.GET(new Request(u));
  }
  if (p === "/api/worktrees") {
    return () => handlers.worktrees.GET(new Request(u));
  }
  return null;
}

export async function startProviderServer() {
  const sockets = new Set();
  const server = http.createServer(async (req, res) => {
    const rawUrl = req.url ?? "/";
    try {
      const handler = dispatch(req.method, rawUrl);
      if (!handler) {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: `no handler for ${req.method} ${rawUrl}` }));
        return;
      }
      const response = await handler();
      const body = await response.text();
      const headers = {};
      response.headers.forEach((value, key) => {
        if (key.toLowerCase() !== "content-length") headers[key] = value;
      });
      res.writeHead(response.status, headers);
      res.end(body);
    } catch (err) {
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: String((err && err.stack) || err) }));
    }
  });
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;
  return {
    baseUrl,
    setProviderState: (name) => state.setProviderState(name),
    assertNoLivePiReads: () => state.assertNoLivePiReads(),
    getRealDataReads: () => state.getRealDataReads(),
    close: () =>
      new Promise((resolve) => {
        for (const socket of sockets) socket.destroy();
        server.close(() => resolve());
      }),
  };
}
