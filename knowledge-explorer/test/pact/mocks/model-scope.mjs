// Mock of lib/model-scope.ts: never reached — loadModelsWithCache is stubbed
// and the loader callback it would invoke is never called. Throw loudly if it
// somehow is, so a mock leak fails the verification instead of reading ~/.pi.
export async function resolveVisibleModels() {
  throw new Error("model-scope is mocked for pact verification: resolveVisibleModels() must not be called");
}

export function selectInitialModelScope() {
  throw new Error("model-scope is mocked for pact verification: selectInitialModelScope() must not be called");
}
