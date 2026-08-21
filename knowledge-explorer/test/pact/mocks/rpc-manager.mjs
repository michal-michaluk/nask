// Mock of lib/rpc-manager.ts: no in-process AgentSession exists during
// provider verification, so every runtime-session query reports nothing.
let runningSessionIds = [];

export function setRunningSessionIds(ids) {
  runningSessionIds = ids;
}

export function getRpcSession() {
  return undefined;
}

export function getRpcSessionInfos() {
  return [];
}

export function getRunningRpcSessionIds() {
  return runningSessionIds;
}

export function subscribeRunningSessions() {
  return () => {};
}

export function notifyRunningChange() {}
