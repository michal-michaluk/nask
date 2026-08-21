// Mock of lib/file-access.ts: the allowed-file-roots ADAPTER boundary. The
// roots themselves come from fixture state (the real module would derive them
// from session cwds / SDK), but the containment decision is delegated to the
// REAL security boundary (lib/path-security.ts — the single implementation
// behind isFilePathAllowed) so the allow-list logic is exercised, not vacated.
import { isPathWithinRoots, isExistingPathWithinRoots } from "@/lib/path-security";

let allowedRoots = new Set();

export function setAllowedRoots(roots) {
  allowedRoots = new Set(roots);
}

export async function getAllowedFileRoots() {
  return allowedRoots;
}

export function isFilePathAllowed(target, roots) {
  return isPathWithinRoots(target, roots);
}

export function isExistingFilePathAllowed(target, roots) {
  return isExistingPathWithinRoots(target, roots);
}

export function allowFileRoot() {}

export function normalizeSlashes(filePath) {
  return filePath.replace(/\\/g, "/");
}

export function isWindowsAbsolutePath(filePath) {
  return /^[a-zA-Z]:[\\/]/.test(filePath);
}
