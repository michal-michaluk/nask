// Shared in-memory registry for fixture "files" and a record of real fs reads.
// CommonJS so both the fs proxy (loaded through node's module hooks) and the
// jiti-loaded mocks share one instance; the maps are also anchored on
// globalThis as a belt-and-suspenders guarantee against double instances.
"use strict";

const g = globalThis;
g.__pactFsFixtures ??= { fileFixtures: new Map(), realDataReads: [] };
const store = g.__pactFsFixtures;

function registerFileFixture(p, fixture) {
  store.fileFixtures.set(p, fixture);
}

function clearFileFixtures() {
  store.fileFixtures.clear();
}

function getFileFixture(p) {
  return store.fileFixtures.get(p);
}

function recordRealDataRead(p) {
  store.realDataReads.push(String(p));
}

function getRealDataReads() {
  return store.realDataReads.slice();
}

function makeFakeStats(fx) {
  const mtime = new Date(fx.mtime ?? "2026-08-21T05:12:22.785Z");
  return {
    size: fx.size ?? 0,
    mode: 33188,
    nlink: 1,
    uid: 501,
    gid: 20,
    rdev: 0,
    blksize: 4096,
    blocks: 8,
    ino: 1,
    mtime,
    mtimeMs: mtime.getTime(),
    atime: mtime,
    atimeMs: mtime.getTime(),
    ctime: mtime,
    ctimeMs: mtime.getTime(),
    birthtime: mtime,
    birthtimeMs: mtime.getTime(),
    isFile: () => fx.isFile ?? true,
    isDirectory: () => fx.isDirectory ?? false,
    isSymbolicLink: () => false,
    isBlockDevice: () => false,
    isCharacterDevice: () => false,
    isFIFO: () => false,
    isSocket: () => false,
  };
}

module.exports = {
  registerFileFixture,
  clearFileFixtures,
  getFileFixture,
  recordRealDataRead,
  getRealDataReads,
  makeFakeStats,
};
