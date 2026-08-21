// Fixture-aware drop-in for the "fs" module, wired through node's module hooks
// (module.registerHooks in route-server.mjs). CommonJS so both ESM imports and
// CJS require() consumers (jiti's babel transform, express, next internals)
// can load it. Every call not targeting a registered fixture path delegates to
// the real fs; data reads that fall through are recorded so the test can
// assert no live pi config was touched.
// require() is deliberate: CommonJS so both ESM imports and CJS require()
// consumers (jiti's babel transform, express, next internals) can load the
// module-hook fixture — an eslint-disable is the only clean way to keep it.
/* eslint-disable @typescript-eslint/no-require-imports */
"use strict";

const realFs = require("node:fs");
const { Readable } = require("node:stream");
const {
  getFileFixture,
  recordRealDataRead,
  makeFakeStats,
} = require("./fs-fixtures.cjs");

function lookUp(p) {
  return getFileFixture(p);
}

function statSync(p, opts) {
  const fx = lookUp(p);
  if (fx) return makeFakeStats(fx);
  return realFs.statSync(p, opts);
}

function lstatSync(p, opts) {
  const fx = lookUp(p);
  if (fx) return makeFakeStats(fx);
  return realFs.lstatSync(p, opts);
}

function existsSync(p) {
  const fx = lookUp(p);
  if (fx) return true;
  return realFs.existsSync(p);
}

function accessSync(p, mode) {
  const fx = lookUp(p);
  if (fx) return undefined;
  return realFs.accessSync(p, mode);
}

function readFileSync(p, ...args) {
  const fx = lookUp(p);
  if (fx) return fx.content;
  recordRealDataRead(p);
  return realFs.readFileSync(p, ...args);
}

function readdirSync(p, ...args) {
  const fx = lookUp(p);
  if (fx && fx.entries) return fx.entries;
  recordRealDataRead(p);
  return realFs.readdirSync(p, ...args);
}

function realpathSync(p, ...args) {
  const fx = lookUp(p);
  if (fx) return p;
  return realFs.realpathSync(p, ...args);
}

function createReadStream(p, opts) {
  const fx = lookUp(p);
  if (fx) {
    return Readable.from([Buffer.from(fx.content ?? "")]);
  }
  recordRealDataRead(p);
  return realFs.createReadStream(p, opts);
}

// Wrap the promise-based data reads too; everything else stays real.
const promises = {
  ...realFs.promises,
  async readFile(p, ...args) {
    const fx = lookUp(p);
    if (fx) return fx.content;
    recordRealDataRead(p);
    return realFs.promises.readFile(p, ...args);
  },
  async readdir(p, ...args) {
    const fx = lookUp(p);
    if (fx && fx.entries) return fx.entries;
    recordRealDataRead(p);
    return realFs.promises.readdir(p, ...args);
  },
};

const proxy = Object.assign({}, realFs, {
  statSync,
  lstatSync,
  existsSync,
  accessSync,
  readFileSync,
  readdirSync,
  realpathSync,
  createReadStream,
  promises,
});

module.exports = proxy;
module.exports.default = proxy;
// Explicit bindings so cjs-module-lexer exposes the overridden functions as
// named ESM exports (`import { statSync } from "fs"` in the route handlers).
module.exports.statSync = statSync;
module.exports.lstatSync = lstatSync;
module.exports.existsSync = existsSync;
module.exports.accessSync = accessSync;
module.exports.readFileSync = readFileSync;
module.exports.readdirSync = readdirSync;
module.exports.realpathSync = realpathSync;
module.exports.createReadStream = createReadStream;
module.exports.promises = promises;
