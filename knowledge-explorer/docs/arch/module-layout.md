# Module layout

```
app/
  api/                    route handlers — see api-routes.md
  layout.tsx              root layout (theme, fonts, manifest)
  globals.css             CSS variables (see below)
  page.tsx                AppShell mount
bin/
  pi-web.js               CLI entry (Node version check, spawns next start)
  pi-web-options.js       port/hostname/password option parsing
  process-lifecycle.js    child-process signal wiring
  node-version.js         Node >= 22.19 check
components/               one component per file (see component-architecture.md)
hooks/                    useAgentSession, useAudio, useTheme, useDragDrop, useIsMobile
lib/                      all non-React logic (pure helpers + SDK wrappers)
public/                   static assets
```

## lib/ conventions

- **One concern per file, with a sibling test** (`*.test.mjs`) — `lib/rpc-manager.ts` +
  `lib/rpc-manager.test.mjs`, `lib/path-security.ts` + tests, etc.
- **Pure helpers live client-safe** where possible (`lib/file-paths.ts`, `lib/markdown.ts`,
  `lib/normalize.ts`) — imported by both server routes and browser components.
- **Server-only modules** (SDK wrappers) stay out of browser bundles: `rpc-manager.ts`,
  `session-reader.ts`, `worktree.ts`, `provider-credential-store.ts`, `file-access.ts`.
- **Shared types** in `lib/types.ts` (UI-level) and `lib/pi-types.ts` (structural types for pi
  SDK objects) — keep the boundary explicit so SDK type churn stays in one file.
- **Wire/API types** in `lib/api-types.ts`; `lib/agent-client.ts` is the only client-side fetch
  helper for agent commands.

## Naming rules

| Kind | Convention | Example |
|------|-----------|---------|
| Route handler | `route.ts` under `app/api/<path>/` | `app/api/agent/[id]/events/route.ts` |
| Hook | `use*` | `useAgentSession.ts` |
| Component | PascalCase, default export | `MessageView.tsx` |
| Pure lib | camelCase module name | `session-reader.ts` |
| Test | `<module>.test.mjs` next to source | `rpc-manager.test.mjs` |

## CSS variables (`app/globals.css`)

```
--bg --bg-panel --bg-hover --bg-selected --border
--text --text-muted --text-dim
--accent --user-bg --tool-bg
--font-mono
```

Components reference these variables only — theming is a single-file change.
