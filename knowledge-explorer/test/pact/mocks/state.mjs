// Provider-state wiring: maps the pact interaction groups to the mocked
// adapters' fixture data. Loaded through jiti so it shares module instances
// with the route handlers.
import { homedir } from "node:os";
import path from "node:path";
import * as piCodingAgent from "./pi-coding-agent.mjs";
import * as sessionReader from "./session-reader.mjs";
import * as fileAccess from "./file-access.mjs";
import * as worktree from "./worktree.mjs";
import * as modelsCache from "./models-cache.mjs";
import * as skillsService from "./skills-service.mjs";
import * as rpcManager from "./rpc-manager.mjs";
import {
  registerFileFixture,
  getRealDataReads as getFsRealDataReads,
} from "./fs-fixtures.cjs";

let F = null; // fixtures bundle configured by route-server
let R = { filesPath: null, cwds: [] }; // paths recorded in the pact contract

export function configure(fixtures) {
  F = fixtures;
  R = fixtures.recordedPaths ?? { filesPath: null, cwds: [] };
}

function sessionsFixtureMap() {
  return new Map(Object.entries(F.sessionDetails));
}

function registerSessionFileFixtures() {
  for (const detail of Object.values(F.sessionDetails)) {
    registerFileFixture(detail.filePath, {
      isFile: true,
      size: 4096,
      mtime: detail.header.timestamp,
    });
  }
}

function setSessionsState() {
  sessionReader.setSessions(F.sessionsList.sessions);
  sessionReader.setSessionDetails(sessionsFixtureMap());
  piCodingAgent.setSessionDetails(sessionsFixtureMap());
  registerSessionFileFixtures();
}

function setFileState() {
  const fx = F.fileAgentsMd;
  // The exact-match files interaction's path is recorded in the contract; the
  // content/language always come from the committed fixture.
  const filePath = R.filesPath ?? fx.path;
  registerFileFixture(filePath, {
    content: fx.content,
    isFile: true,
    size: Buffer.byteLength(fx.content),
    mtime: "2026-08-21T05:12:22.785Z",
  });
}

function setDirectoryFixtures() {
  // Contract cwds answer as directories from the registry, so the models route's
  // fs/promises.stat(cwd) and the worktrees route's existsSync(cwd) never touch
  // the real filesystem — and stay portable across machines. The /fixtures
  // namespace is the deterministic home of all fake fixture paths.
  for (const cwd of R.cwds) {
    registerFileFixture(cwd, { isFile: false, isDirectory: true });
  }
  registerFileFixture("/fixtures", { isFile: false, isDirectory: true });
}

function setFileAccessState() {
  const roots = new Set([...R.cwds]);
  if (R.filesPath) roots.add(path.dirname(R.filesPath));
  roots.add("/fixtures");
  fileAccess.setAllowedRoots([...roots]);
  setDirectoryFixtures();
}

function setModelsState() {
  modelsCache.setModels(F.models);
}

function setSkillsState() {
  skillsService.setSkills(F.skills);
}

function setWorktreesState() {
  worktree.setProject(F.worktrees);
  worktree.setWorktrees(F.worktrees.worktrees);
}

function setRunningState() {
  rpcManager.setRunningSessionIds(F.running.runningSessionIds);
}

function setHomeState() {
  // GET /api/home answers from os.homedir(); nothing to configure.
}

export function setProviderState(name) {
  switch (name) {
    case "default":
    case "all fixtures present":
      setSessionsState();
      setFileState();
      setModelsState();
      setSkillsState();
      setWorktreesState();
      setRunningState();
      setFileAccessState();
      break;
    case "sessions exist":
      setSessionsState();
      setFileAccessState();
      break;
    case "session detail exists":
      setSessionsState();
      break;
    case "file exists":
      setFileState();
      setFileAccessState();
      break;
    case "models configured":
      setModelsState();
      setFileAccessState();
      break;
    case "skills loaded":
      setSkillsState();
      setFileAccessState();
      break;
    case "no worktrees":
      setWorktreesState();
      setFileAccessState();
      break;
    case "no running sessions":
      setRunningState();
      break;
    case "home directory available":
      setHomeState();
      break;
    default:
      throw new Error(`Unknown provider state: ${name}`);
  }
}

// Env guard: fail the verification if any real fs data read escaped the mock
// layer into the live pi configuration.
export function assertNoLivePiReads() {
  const home = homedir();
  const forbidden = [path.join(home, ".pi"), path.join(home, ".agents")];
  const bad = getRealDataReads().filter(
    (p) =>
      forbidden.some((f) => p.startsWith(f)) || /[\\/]\.pi[\\/]agent/.test(p),
  );
  if (bad.length > 0) {
    throw new Error(
      `Pact provider verification touched live pi configuration:\n${bad.join("\n")}`,
    );
  }
}

export function getRealDataReads() {
  return getFsRealDataReads();
}
