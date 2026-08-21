// Fixture-aware drop-in for "fs/promises", wired through node's module hooks
// (module.registerHooks in route-server.mjs) together with fs-proxy.cjs.
// The models route imports `{ stat } from "fs/promises"`; registered paths
// (contract cwds, fixture files) answer from the in-memory registry, everything
// else delegates to the real module.
// require() is deliberate: module-hook fixtures must stay CommonJS so both ESM
// imports and CJS require() consumers (jiti's babel transform, express, next
// internals) can load them — see fs-proxy.cjs for the same rationale.
/* eslint-disable @typescript-eslint/no-require-imports */
"use strict";

const realFsp = require("node:fs/promises");
const {
  getFileFixture,
  recordRealDataRead,
  makeFakeStats,
} = require("./fs-fixtures.cjs");

function lookUp(p) {
  return getFileFixture(p);
}

async function stat(p, opts) {
  const fx = lookUp(p);
  if (fx) return makeFakeStats(fx);
  return realFsp.stat(p, opts);
}

async function lstat(p, opts) {
  const fx = lookUp(p);
  if (fx) return makeFakeStats(fx);
  return realFsp.lstat(p, opts);
}

async function readFile(p, ...args) {
  const fx = lookUp(p);
  if (fx) return fx.content;
  recordRealDataRead(p);
  return realFsp.readFile(p, ...args);
}

async function readdir(p, ...args) {
  const fx = lookUp(p);
  if (fx && fx.entries) return fx.entries;
  recordRealDataRead(p);
  return realFsp.readdir(p, ...args);
}

const proxy = Object.assign({}, realFsp, { stat, lstat, readFile, readdir });

module.exports = proxy;
module.exports.default = proxy;
module.exports.stat = stat;
module.exports.lstat = lstat;
module.exports.readFile = readFile;
module.exports.readdir = readdir;
