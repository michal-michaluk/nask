// Mock of lib/session-file-references.ts: session-file reference checks are
// not part of the contract; the file-access fixture already authorizes every
// contract path, so this adapter always reports "not referenced" (which keeps
// the real session-reader graph — and the real SDK — out of the test).
export async function isFilePathReferencedBySession() {
  return false;
}

export async function isBashOutputPathReferencedBySession() {
  return false;
}
