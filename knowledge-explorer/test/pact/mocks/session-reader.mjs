// Mock of lib/session-reader.ts: SessionManager/path-cache adapter boundary.
// All reads come from in-memory fixtures registered by the provider states.
let sessions = [];
let details = new Map(); // sessionId -> detail fixture
let contextByLeaf = new Map(); // leafId -> context fixture

export function setSessions(list) {
  sessions = list;
}

export function setSessionDetails(map) {
  details = map;
  contextByLeaf = new Map();
  for (const detail of map.values()) {
    contextByLeaf.set(detail.leafId, detail.context);
  }
}

export async function listAllSessions(options = {}) {
  return sessions;
}

export async function attachSessionProjectInfo(sessionInfos) {
  return sessionInfos;
}

export function mergeSessionLists(persistedSessions) {
  return persistedSessions;
}

export async function resolveSessionPath(sessionId) {
  return details.get(sessionId)?.filePath ?? null;
}

export async function resolveSessionIdByPath() {
  // Matches the pact example's parentSessionId (value is type-matched via
  // $.info). Keeps the key present in every session-detail response.
  return "01a0225f-999a-7cfb-bec2-ef8e7606ef86";
}

export function cacheSessionPath() {}

export function invalidateSessionPathCache() {}

export function invalidateSessionListCache() {}

export function readSessionHeader() {
  return null;
}

export function getSessionEntries() {
  return [];
}

export function buildSessionContext(_entries, leafId) {
  return contextByLeaf.get(leafId) ?? { messages: [], entryIds: [] };
}
