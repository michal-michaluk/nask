# Web Agentic — Architecture Guide

Unified documentation track for building **browser UIs around an agent SDK**. The reference
implementation is the [Pi Web](https://github.com/agegr/pi-web) application — a production Next.js
16 web app that hosts pi coding-agent sessions in the browser: browse and resume conversations,
send messages, watch tool calls stream in, configure models and skills, and inspect project files.

The docs below are written from the real Pi Web codebase (`example/` in this blueprint).
Each pattern names the exact module that implements it.

## Architecture & setup

- **architecture.md** — system diagram: Browser ↔ Next.js server ↔ in-process AgentSession
- **api-routes.md** — the full route map (sessions, agent RPC, SSE, auth, files, worktrees)
- **module-layout.md** — how `app/api`, `lib`, `components`, and `hooks` are organized
- **deployment.md** — shipping as an npx package, bin entry, ports, HTTP Basic Auth

## Session lifecycle & streaming

- **session-rpc.md** — AgentSession lifecycle: registry on `globalThis`, idle timeout, fork, startup preferences
- **sse-streaming.md** — SSE event bus, reconnect, running-state reconciliation, monotonic run ids
- **session-file-format.md** — `.jsonl` session files, toolCall normalization, fork vs in-session branch

## UI

- **component-architecture.md** — AppShell, ChatWindow, MessageView, sidebar, tabs, hooks
- **i18n.md** — locale registry and message interpolation

## Agent-side features

- **model-config-auth.md** — models.json, provider auth (API key / OAuth / device code), enabledModels scoping
- **plugins-skills.md** — package plugin management, skills service, install & search
- **worktrees.md** — git worktree switching and project grouping
- **file-access-security.md** — allow-list file access and the path security boundary

## Quality

- **testing.md** — node:test unit tests, typecheck, lint
- **quality-gates.md** — deterministic gate matrix (G1–G10)

## Knowledge Explorer (delta vs blueprint)

- **knowledge-explorer.md** — delta doc for the `knowledge-explorer` app (this workspace): custom tool
  `rag_search` (inline extension, `rag` CLI contract), custom agent pi `consultant`
  (`.pi/agents/consultant.md`, `prompt_mode: replace`, tools `rag_search` + `read`),
  session wiring (`systemPromptOverride`, toolNames from agent frontmatter), auth off by default,
  model from config. Source of truth: `docs/spec/knowledge-explorer.md` (repo root).

## Source repo

The example is a working copy of [agegr/pi-web](https://github.com/agegr/pi-web) (MIT licensed).
When the upstream app changes, refresh `example/` and update these docs.
