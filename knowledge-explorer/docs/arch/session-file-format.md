# Session file format

Pi stores every session as a JSONL file under `~/.pi/agent/sessions/<encoded-cwd>/<timestamp>_<uuid>.jsonl`.
The web app reads these files directly for browsing and writes through the SDK for mutations.

## Line types

```jsonl
{"type":"session","version":3,"id":"<uuid>","timestamp":"...","cwd":"/path","parentSession":"/abs/path/to/parent.jsonl"}
{"type":"model_change","id":"<8hex>","parentId":null,"provider":"zenmux","modelId":"claude-sonnet-4-6","timestamp":"..."}
{"type":"message","id":"<8hex>","parentId":"<8hex>","message":{"role":"user","content":"..."}}
{"type":"message","id":"<8hex>","parentId":"<8hex>","message":{"role":"assistant","content":[...],...}}
{"type":"message","id":"<8hex>","parentId":"<8hex>","message":{"role":"toolResult","toolCallId":"...","content":[...]}}
{"type":"compaction","id":"<8hex>","parentId":"<8hex>","summary":"...","firstKeptEntryId":"<8hex>","tokensBefore":N}
{"type":"session_info","id":"...","parentId":"...","name":"user-defined name"}
```

- `entryIds[]` in `SessionContext` is a **parallel array to `messages[]`** — it maps each displayed
  message back to its `.jsonl` entry id, used for fork and `navigate_tree` calls. Keep them in sync.

## Two kinds of branching — don't confuse them

| | Fork | In-session branch |
|---|---|---|
| Trigger | Fork button on a user message | Continue button / BranchNavigator |
| File | Creates a new independent `.jsonl` file | `navigate_tree` within the same file |
| Sidebar | Child node via `parentSession` header | Shared `parentId` entries |
| Context switch | Implicit (new session id) | `GET /api/sessions/[id]/context?leafId=` |

## Sessions can be fully rewritten

`parentSession` in the header is **display metadata only** — it has zero effect on chat content.
It is safe to `writeFileSync` the entire file (pi itself does this during migrations). This is used
when cascade-reparenting children on delete.

## Reading strategy

`lib/session-reader.ts` wraps `SessionManager` helpers and keeps a path cache. `GET /api/sessions`
groups sessions by project (resolving worktree top-levels back to the main repo root — see
`worktrees.md`); `GET /api/sessions/[id]` reads the single `.jsonl` file directly.
