# Worktrees & project grouping

The sidebar groups sessions by project so all worktrees of one repository appear under the same
project row. `lib/worktree.ts` implements both resolution and operations; `/api/worktrees`
serves them.

## Resolution

- Linked worktree top-levels resolve back to the main repo `projectRoot`; `listAllSessions()`
  attaches that to each `SessionInfo`, so all worktrees for one repo group together.
- Sessions whose cwd points at a removed worktree are inferred back into the main project instead
  of becoming a phantom project row.

## Operations

| Action | Behavior |
|--------|----------|
| Create | New worktrees under `<repoRoot>-worktrees/<sanitized-branch>`; existing branch → `git worktree add`, otherwise `git worktree add -b` |
| Switch | Sidebar switches the current checkout |
| Remove dirty | Returns `409` with `{ dirty: true }` so the UI can ask before retrying with `force` |

## Path pitfalls (Windows)

- git prints POSIX-style absolute paths even on Windows — every path read out of git goes through
  `toNativePath()` (`lib/paths.ts`) before it is compared or returned.
- Compare paths with `samePath()`, never `===` — raw equality made `isTopLevel` permanently false
  on Windows and hid the worktree switcher entirely.
- **Branch names are not paths** and must keep their forward slashes.
- Browser code cannot apply Node path rules, so `/api/worktrees` resolves `currentWorktreePath`
  **server-side**; the sidebar uses that identity for highlighting and removal fallback.
