// Mock of lib/models-cache.ts: models data comes from the fixture state, so
// the real model runtime (createAgentSessionServices / settings.json / ~/.pi)
// is never consulted.
let modelsData = null;

export function setModels(data) {
  modelsData = data;
}

export async function loadModelsWithCache(_cwd, _loader) {
  return modelsData;
}

export function withModelRuntimeError(data) {
  return data;
}

export function withSafeModelLoadFailure(data) {
  return data;
}

export function invalidateModelsCache() {}
