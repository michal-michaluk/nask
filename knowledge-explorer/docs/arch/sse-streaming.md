# SSE streaming

Agent events stream from the Next.js server to the browser over Server-Sent Events. The client
side lives in `hooks/useAgentSession.ts`; the wire plumbing in `lib/agent-event-*.ts`.

## Event flow

1. `ChatWindow` opens `GET /api/agent/[id]/events` **before each prompt**.
2. Server subscribes to the wrapper's `session.subscribe()` and forwards raw agent events as `data: {...}`.
3. `prompt_done` completes the current UI stage and notification — but the SSE connection stays
   open for a **30-second grace window** and is reused by the next prompt.
4. `agent_start` cancels that close timer; `agent_settled` finishes extension-injected runs that
   have no wrapper-level `prompt_done` and starts a fresh grace window.

**Do not close on the first `agent_end`** — retries, compaction, and extension-queued messages can
continue the same logical prompt.

## Reconnect & reconciliation

- **Refresh mid-stream**: on `ChatWindow` mount, `GET /api/agent/[id]` returns the current state.
  If `state.isStreaming === true`, the SSE connection is reconnected automatically.
  `thinkingLevel` and `isCompacting` are synced from this response too.
- **Running-state polling**: the sidebar polls `/api/agent/running` every 2.5 s while the tab is
  visible, and pauses in background tabs. The session-list response is the initial fallback.
- **Reconciliation**: while a run is active, `useAgentSession` periodically calls
  `GET /api/agent/[id]` and also reconciles on `visibilitychange` / `online`. This fixes missed
  terminal events from background tabs or half-open connections.

## Monotonic run ids

Prompt runs use a monotonic run id. Late SSE or slow reconciliation responses from an *old* run
must be ignored so they cannot resurrect stale streaming bubbles — guard every event handler and
reconciliation result with the current run id.

## Compaction events

Newer pi emits `compaction_start` / `compaction_end`; older versions emitted
`auto_compaction_start` / `auto_compaction_end`. Accept both sets to keep `isCompacting` in sync.

- Streaming compaction: non-blocking SSE events.
- Manual compact: a blocking POST — the button stays disabled until the response returns.

## Field normalization

Pi stores `toolCall` blocks as `{type:"toolCall", id, name, arguments}` but the UI type
`ToolCallContent` uses `{toolCallId, toolName, input}`. `normalizeToolCalls()` in
`lib/normalize.ts` bridges this — called in both `lib/session-reader.ts` (file load) and
`ChatWindow.handleAgentEvent()` (streaming). One helper, two call sites.
