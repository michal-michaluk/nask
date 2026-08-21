# Testing

## Unit tests — `node:test`, no framework

Tests run directly with Node's built-in test runner — no Jest/Vitest dependency:

```sh
npm test
# → node --experimental-strip-types --test "app/**/*.test.mjs" "components/**/*.test.mjs" "hooks/**/*.test.mjs" "lib/**/*.test.mjs" "public/**/*.test.mjs"
```

- Tests live **next to the source** as `<module>.test.mjs` (e.g. `lib/rpc-manager.test.mjs`).
- `--experimental-strip-types` lets `.mjs` tests import `.ts` modules directly — the test suite
  needs no build step.
- The suite is fast and safe to run during development; there is no DOM/SSE simulation — pure
  logic (normalization, path security, provider listing, presets, i18n) is what gets unit-tested.

## Typecheck

```sh
node_modules/.bin/tsc --noEmit
```

TypeScript 5 strict. This is the fastest full-project correctness check.

## Lint

```sh
npm run lint   # eslint .
```

`eslint.config.mjs` — flat config with `eslint-config-next` (Next.js + React rules).

## Build (production only)

```sh
npm run build   # next build --webpack
```

**Never run `next build` during dev** — it pollutes `.next/` and breaks `npm run dev`.

## Coverage areas in the example

| Area | Test files |
|------|-----------|
| Session reading | `session-reader.test.mjs`, `session-path.test.mjs`, `session-file-references.test.mjs` |
| RPC lifecycle | `rpc-manager.test.mjs`, `rpc-manager-shutdown.test.mjs`, `rpc-manager-widgets.test.mjs` |
| Event streaming | `agent-event-*.test.mjs`, `streaming-message.test.mjs` |
| Security | `path-security` (via `file-access.test.mjs`), `request-security.test.mjs`, `project-trust.test.mjs` |
| Models/auth | `model-scope.test.mjs`, `provider-listing.test.mjs`, `provider-api-key-route.test.mjs`, `web-auth.test.mjs` |
| Files | `file-access.test.mjs`, `file-upload.test.mjs`, `directory-browser.test.mjs`, `file-fuzzy.test.mjs` |
| Worktrees | `worktree.test.mjs` |
| UI logic | `chat-lazy-load.test.mjs`, `message-display.test.mjs`, `session-row-context-menu.test.mjs`, `tool-presets.test.mjs` |
| i18n | `lib/i18n/format.test.mjs`, `lib/i18n/registry.test.mjs` |
