# API Routes

All routes live under `app/api/`. They fall into five groups: sessions, agent RPC, auth,
files/worktrees, and configuration.

## Sessions (read/write `.jsonl` files)

| Route | Methods | Purpose |
|-------|---------|---------|
| `/api/sessions` | GET | List all sessions (grouped by project) |
| `/api/sessions/[id]` | GET/PATCH/DELETE | Read, rename, delete a session |
| `/api/sessions/[id]/context` | GET | `?leafId=` — context for a specific leaf (in-session branch) |
| `/api/sessions/[id]/export` | GET | Exported HTML for a session |

## Agent RPC (in-process AgentSession)

| Route | Methods | Purpose |
|-------|---------|---------|
| `/api/agent/new` | POST | `{ cwd, message, toolNames?, provider?, modelId? }` — create a session |
| `/api/agent/[id]` | GET / POST | GET state (isStreaming, thinkingLevel, isCompacting) \| POST any command |
| `/api/agent/[id]/events` | GET | SSE stream of agent events |
| `/api/agent/running` | GET | Currently-running session ids |
| `/api/agent/running/events` | GET | SSE stream of currently-running session ids |

## Auth & models

| Route | Methods | Purpose |
|-------|---------|---------|
| `/api/auth/providers` | GET | OAuth provider list |
| `/api/auth/all-providers` | GET | API-key provider list |
| `/api/auth/api-key/[provider]` | GET/POST/DELETE | Provider API-key status/storage |
| `/api/auth/login/[provider]` | GET / POST | OAuth/device-code SSE stream \| manual code |
| `/api/auth/logout/[provider]` | POST | OAuth logout |
| `/api/models` | GET | `{ models, modelList, defaultModel }` |
| `/api/models-config` | GET/PUT | Read/write `~/.pi/agent/models.json` |
| `/api/models-config/catalog` | GET | models.dev pricing presets |
| `/api/models-config/discover` | POST | Fetch a configured provider's upstream model list |
| `/api/models-config/test` | POST | Test a configured model/provider |

## Files & worktrees

| Route | Methods | Purpose |
|-------|---------|---------|
| `/api/files/[...path]` | GET | File contents for the viewer (allow-list only) |
| `/api/home` | GET | User home directory |
| `/api/cwd/validate` | POST | Validate/select a cwd (grants a file root) |
| `/api/default-cwd` | POST | Create `~/pi-cwd-YYYYMMDD` |
| `/api/worktrees` | GET/POST/DELETE | Git worktrees |

## Plugins & skills

| Route | Methods | Purpose |
|-------|---------|---------|
| `/api/plugins` | GET/POST | Package plugin install/remove/update/enable/disable |
| `/api/skills` | GET/PATCH | Loaded skills + `disable-model-invocation` toggling |
| `/api/skills/install` | POST | Install through `npx skills add ... --agent pi` |
| `/api/skills/search` | GET/POST | skills.sh search |

## Conventions

- **SSE routes return `text/event-stream`**; all others return JSON.
- **Never expose raw credentials**: API-key status endpoints report presence, not the key.
- **Path params are session ids** (UUIDs or encoded cwds), never raw filesystem paths.
- Client uses the typed `lib/agent-client.ts` helper instead of hand-rolled `fetch` for agent commands.
