#!/usr/bin/env node
/**
 * serve-static — tiny static file server for a build directory (default
 * storybook-static/). Used by scripts/sb-smoke.mjs to serve the built
 * Storybook; standalone `node scripts/serve-static.mjs` also works.
 *
 * - correct content-types for the Storybook build (html/js/css/json/svg/fonts)
 * - directory request → index.html
 * - path-traversal safe (resolved path must stay inside the served root)
 * - SIGTERM/SIGINT close the server and exit 0 (no orphans)
 *
 * Env: STATIC_PORT (default 6007), STATIC_DIR (default storybook-static/).
 */
import { createServer } from "node:http";
import { createReadStream, existsSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const PORT = Number(process.env.STATIC_PORT ?? 6007);
const ROOT_DIR = path.resolve(ROOT, process.env.STATIC_DIR ?? "storybook-static");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json",
};

const server = createServer((req, res) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, `http://127.0.0.1:${PORT}`).pathname);
  } catch {
    res.writeHead(400);
    res.end("bad request");
    return;
  }
  if (pathname.endsWith("/")) pathname += "index.html";

  const filePath = path.resolve(ROOT_DIR, `.${pathname}`);
  const rootPrefix = path.resolve(ROOT_DIR) + path.sep;
  if (filePath !== path.resolve(ROOT_DIR) && !filePath.startsWith(rootPrefix)) {
    res.writeHead(404);
    res.end("not found");
    return;
  }
  if (!existsSync(filePath) || !statSync(filePath).isFile()) {
    res.writeHead(404);
    res.end("not found");
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { "content-type": MIME[ext] ?? "application/octet-stream" });
  createReadStream(filePath).pipe(res);
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`static server ready on :${PORT} (serving ${ROOT_DIR})`);
});

const shutdown = () => {
  server.close(() => process.exit(0));
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
