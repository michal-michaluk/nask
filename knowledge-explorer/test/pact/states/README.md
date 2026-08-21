# Pact provider-verify fixtures (provider states)

The pact (`pacts/pi-web-ui-api.json`) records no provider states, so verification
runs every interaction against the **default** state: all fixtures present.
Each fixture file below maps 1:1 to an interaction group. Values satisfy the
pact's exact-match fields (fields without a matching rule must equal the
recorded example — e.g. `transient: false`, `disableModelInvocation: false`,
`projectResourcesLoaded: true`, `isGit: true`, `currentWorktreePath: null`).

| State | Fixture file | Interaction(s) |
|---|---|---|
| `default` / `all fixtures present` | all files | every interaction (used by the state-less pact) |
| `sessions exist` | `sessions-list.json`, `session-*.json` | `GET /api/sessions`, `GET /api/sessions/[id]` |
| `session detail exists` | `session-*.json` | `GET /api/sessions/[id]` |
| `file exists` | `file-agents-md.json` | `GET /api/files/...` (exact path from the contract) |
| `models configured` | `models.json` | `GET /api/models?cwd=...` |
| `skills loaded` | `skills.json` | `GET /api/skills?cwd=...` |
| `no worktrees` | `worktrees.json` | `GET /api/worktrees?cwd=...` |
| `no running sessions` | `running.json` | `GET /api/agent/running` |
| `home directory available` | `home.json` | `GET /api/home` |

The states are wired to the mocked adapters through `test/pact/mocks/state.mjs`
(`setProviderState`), which is also registered as the Verifier's `stateHandlers`.

## Machine-recorded paths are contract-derived

The exact-match interactions (files path, `?cwd=` query values) carry paths
recorded from the machine that captured the pact. `route-server.mjs` reads
those paths out of the pact at startup and registers them in the in-memory fs
registry (`fs-fixtures.cjs`):

- the files interaction path is served with the committed
  `file-agents-md.json` content (the `path` field there is a fallback reference
  only — the contract path wins);
- contract `cwd`s are registered as **directories**, so
  `fs/promises.stat(cwd)` (models route) and `existsSync(cwd)` (worktrees
  route) never touch the real filesystem.

A re-capture on another machine therefore only needs the pact regenerated —
fixture registration follows the contract.

## What is mocked vs. exercised for real

- Mocked adapters (jiti alias map): `lib/session-reader`, `lib/rpc-manager`,
  `lib/file-access`, `lib/worktree`, `lib/models-cache`, `lib/model-scope`,
  `lib/project-trust`, `lib/skills-service`, `lib/session-file-references`,
  `@earendil-works/pi-coding-agent`, `@earendil-works/pi-ai`, plus the node
  builtins `fs` / `fs/promises` via `module.registerHooks` (fixture-aware
  proxies in `mocks/fs-proxy.cjs` / `mocks/fs-promises.cjs`).
- Exercised for real: `lib/path-security.ts` containment checks (the
  file-access mock delegates `isFilePathAllowed` / `isExistingFilePathAllowed`
  to it with fixture-configured roots), `lib/project-tree`,
  `lib/session-timing`, `lib/session-path`, `lib/project-identity`, and all
  route-handler logic.

`/fixtures/...` paths are fake — they are served from the in-memory fixture
registry, never from the real filesystem, and never under `~/.pi`.
