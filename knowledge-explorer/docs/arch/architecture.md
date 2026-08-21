# Architecture

Pi Web is a Next.js 16 app server that hosts **in-process agent sessions** and exposes them to a
browser through a typed REST + SSE surface. It reads and writes the same configuration and session
files as the pi TUI, so no separate backend or database is needed.

## System diagram

```
Browser                Next.js Server              AgentSession (in-process)
  │                        │                               │
  ├─ GET /api/sessions ────▶ reads ~/.pi/agent/sessions/   │
  ├─ GET /api/sessions/[id] reads .jsonl file directly     │
  ├─ GET /api/agent/running ───────▶ running id snapshot   │
  │                        │                               │
  ├─ send message ─────────▶ POST /api/agent/[id]          │
  │                        │   startRpcSession() ─────────▶│ createAgentSession()
  │                        │   session.send(cmd) ─────────▶│ session.prompt()
  │                        │                               │
  ├─ SSE connect ──────────▶ GET /api/agent/[id]/events    │
  │                        │   session.onEvent() ◀─────────│ session.subscribe()
  │◀── data: {...} ─────────│                               │
```

## Two access paths

**Session browsing (read-only).** The sidebar list, message history, context, and export all read
`.jsonl` files directly through SDK `SessionManager` helpers and `lib/session-reader.ts`. No
`AgentSession` object is created — browsing is cheap and safe, and works while pi itself is running.

**Sending a message.** `startRpcSession()` in `lib/rpc-manager.ts` creates a real `AgentSession`
in the Next.js server process. All commands (`prompt`, `fork`, `navigate_tree`, `get_tools`, …)
go through `session.send(cmd)`; events flow back over an SSE subscription.

## Runtime separation

The web server's runtime concerns (Next.js host, port, env) are kept separate from the project
command environment. The built-in project shell sanitizes `PORT`, `NODE_ENV`, and `NEXT_*`
variables before running agent commands — see `docs/adr/0001-isolate-project-command-environments.md`
in the example and `lib/` helpers like `project-trust.ts`.

## Key files

| Concern | Implementation |
|---------|----------------|
| RPC lifecycle | `lib/rpc-manager.ts` (AgentSessionWrapper + registry + startRpcSession) |
| Session reading | `lib/session-reader.ts` (SessionManager wrappers, path cache, context adapter) |
| Event streaming | `lib/agent-event-stream.ts`, `lib/agent-event-connection.ts`, `lib/agent-event-wire.ts` |
| Typed client | `lib/agent-client.ts` (typed fetch helper for /api/agent) |
| Shared types | `lib/types.ts`, `lib/pi-types.ts`, `lib/api-types.ts` |
| Field normalization | `lib/normalize.ts` (toolCall field name mismatch) |
| Security | `lib/path-security.ts`, `lib/file-access.ts`, `lib/request-security.ts` |
| Worktrees | `lib/worktree.ts`, `app/api/worktrees/route.ts` |
| Models/auth | `lib/model-scope.ts`, `lib/provider-listing.ts`, `lib/provider-listing-runtime.ts` |
