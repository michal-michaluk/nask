// Mock of @earendil-works/pi-coding-agent as imported by the route handlers.
// SessionManager.open() returns an in-memory fixture session; nothing touches
// the real pi SDK or ~/.pi.
let sessionDetails = new Map(); // sessionId -> detail fixture

export function setSessionDetails(map) {
  sessionDetails = map;
}

export function getAgentDir() {
  return "/fixtures/agent-dir";
}

export function parseFrontmatter() {
  return { frontmatter: {} };
}

export function createAgentSessionServices() {
  throw new Error(
    "pi-coding-agent is mocked for pact provider verification: createAgentSessionServices() must never be called (models load is stubbed).",
  );
}

export class SessionManager {
  static open(filePath) {
    const detail = [...sessionDetails.values()].find(
      (d) => d.filePath === filePath,
    );
    if (!detail) {
      throw new Error(
        `Mock SessionManager.open(): no fixture registered for ${filePath}`,
      );
    }
    return new SessionManager(detail);
  }

  constructor(detail) {
    this.detail = detail;
  }

  getSessionFile() {
    return this.detail.filePath;
  }

  getEntries() {
    return [];
  }

  getLeafId() {
    return this.detail.leafId;
  }

  getTree() {
    return this.detail.tree;
  }

  getHeader() {
    return this.detail.header;
  }

  getSessionName() {
    return this.detail.sessionName;
  }

  appendSessionInfo() {
    // PATCH is not part of the REST contract; no-op.
  }
}
