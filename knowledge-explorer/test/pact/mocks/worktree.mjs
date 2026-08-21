// Mock of lib/worktree.ts: git worktree resolution is replaced by fixtures.
// No git subprocess runs during provider verification.
let project = { projectRoot: "", isTopLevel: false };
let worktrees = [];

export function setProject(p) {
  project = p;
}

export function setWorktrees(list) {
  worktrees = list;
}

export async function resolveProject() {
  return project;
}

export async function listWorktrees() {
  return worktrees;
}

export function findCurrentWorktreePath() {
  return null;
}

export async function addWorktree() {
  throw new Error("addWorktree is not part of the pact REST contract");
}

export async function removeWorktree() {
  throw new Error("removeWorktree is not part of the pact REST contract");
}
