# Session RPC — AgentSession lifecycle

The core of an agentic web app is the **in-process agent session**. Pi Web wraps the pi SDK's
`AgentSession` in `lib/rpc-manager.ts` and exposes it over REST + SSE.

## One wrapper per session id

- Each session id gets exactly one `AgentSessionWrapper`, keyed in `globalThis.__piSessions`.
- **`globalThis` survives Next.js hot-reload; a plain module-level `Map` does not.** This is the
  reason for the global keying — never "fix" it to a module-scope map.
- Wrappers are destroyed on: idle timeout, session delete, and after fork.

## Idle timeout & start locking

- Idle timeout: **10 minutes**. After that the AgentSession is destroyed; the next message reloads it.
- Concurrent `startRpcSession()` calls share a **single start Promise** (`globalThis.__piStartLocks`),
  so two rapid requests cannot create two sessions from the same file.

## Fork must destroy the wrapper immediately

`AgentSession.fork()` **mutates the wrapper's inner state in-place** — after the fork, `inner.sessionId`
is the *new* session's id. If the wrapper stays alive in the registry under the old id, the next
request gets the already-forked state, and subsequent forks produce a corrupt `parentSession` chain.

**Fix (implemented in `rpc-manager.ts`)**: `send("fork")` captures the `newSessionId`, then calls
`this.destroy()` before returning. The next request for the original session reloads a clean
AgentSession from the original `.jsonl` file.

## New-session construction

`POST /api/agent/new` (`{ cwd, message, toolNames?, provider?, modelId? }`):

1. Resolve `enabledModels` scope via `lib/model-scope.ts` → `resolveModelScopeWithDiagnostics()`
   (the same resolution the TUI uses; fall back to all models when patterns resolve to nothing).
2. Apply the selected initial model, thinking pin, and SDK-native `scopedModels` **atomically**
   during `AgentSession` construction.
3. Pass `toolNames[]` as the tool allow-list. For fully-disabled tools, pass an empty list and
   force `agent.state.systemPrompt = ""` after startup/reload/resource discovery.

## Startup preferences

- `lib/startup-preferences.ts` persists the *effective* values of explicit browser
  model/thinking selections **without replaying** `set_model` / `set_thinking_level`.
- Implicit `enabledModels` fallbacks and thinking pins are not persisted.
- `GET /api/models` returns `defaultModel` from `~/.pi/agent/settings.json`; the composer
  pre-selects it for fresh sessions only.

## Tool presets

- Tool names are set at creation (`toolNames[]`); for existing sessions the active preset is
  inferred on mount via `get_tools` → `getPresetFromTools()` (`lib/tool-presets.ts`:
  PRESET_NONE / READ_ONLY / DEFAULT / FULL).
- The last user-selected preset lives in browser `localStorage` (`lib/tool-preset-preference.ts`)
  and initializes **fresh-session composers only**. Existing sessions never trust that
  preference — they use live `get_tools` state or pi's default.
