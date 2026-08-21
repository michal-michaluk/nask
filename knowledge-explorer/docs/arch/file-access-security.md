# File access security

`/api/files` is **intentionally not a general filesystem browser**. Every path served must be
inside an allow-list of roots. This is a hard security boundary — a web agent UI has high
privileges and runs on localhost.

## Allow-list roots

Allowed roots come from:

- session cwds and their resolved project roots
- `~/pi-cwd-*` directories
- roots explicitly granted by `allowFileRoot()`

Granting happens in three places: `POST /api/cwd/validate` (validate/select a cwd),
`POST /api/default-cwd` (create `~/pi-cwd-YYYYMMDD`), and `/api/worktrees` (new worktrees).

## Single security implementation

`lib/path-security.ts` — `isPathWithinRoots()` — is **the one implementation** behind
`isFilePathAllowed()`. Rules:

- Roots are stored slash-normalized, but that is a Set-key convention, not a correctness
  requirement: the checker **re-resolves and case-folds both sides**, so either path form
  authorizes correctly.
- Keep that single implementation. A second, divergent path check elsewhere is a vulnerability.
- `lib/file-access.ts` (`allowed-roots.ts`) owns the root registry and the file-serving rules.

## Request-level security

- `lib/request-security.ts` — cross-check request params and paths before touching the filesystem.
- `bounded-form-data.ts` — cap upload sizes (file upload into projects).
- `file-upload.ts` — uploads land inside allowed roots only.

## Project trust

- `lib/project-trust.ts` + `ProjectTrustDialog.tsx` — first access to a project asks for trust;
  the trust decision is persisted per project root.

## Worktree caveats

- git prints POSIX-style absolute paths even on Windows — every path read out of git goes through
  `toNativePath()` (`lib/paths.ts`) before comparison or return; compare with `samePath()`,
  never `===`.
- Worktree operations are guarded by the same allowed-root rules as `/api/files`.
