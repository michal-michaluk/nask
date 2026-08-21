// Mock of lib/project-trust.ts: project trust is assumed for the fixture cwd.
export function projectTrustReloadOptions() {
  return undefined;
}

export function getProjectTrustStatus() {
  return { trusted: true };
}
