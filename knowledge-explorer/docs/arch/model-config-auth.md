# Model config & provider auth

`ModelsConfig` (modal) combines models from `~/.pi/agent/models.json` with provider auth status
from pi's `AuthStorage` / `ModelRegistry`. Editing writes back through the same settings files pi
uses, so the TUI and the web app always agree.

## enabledModels scoping

The `enabledModels` setting uses pi's `--models` syntax:

- minimatch globs against `provider/modelId` or a bare `modelId`
- fuzzy matching for non-glob patterns
- optional `:thinkingLevel` suffix

**Never compare those patterns as literal strings.** `lib/model-scope.ts` delegates to the SDK's
`resolveModelScopeWithDiagnostics()` so pi-web and the TUI agree on the visible model list, and
falls back to all available models when patterns resolve to nothing. `startRpcSession()` resolves
the scope before creating an AgentSession and passes the selected initial model, thinking pin, and
SDK-native `scopedModels` atomically; `GET /api/models` reuses the helper only for selector data,
`thinkingLevelPins`, and `modelScopeWarnings` display.

## Provider listing is capability-driven, never id-driven

`lib/provider-listing.ts` decides membership from `auth.apiKey.login` / `auth.oauth` **plus the
stored credential type**, so dual-auth providers (anthropic and github-copilot today — which
providers declare both changes between SDK releases, so never assume it from an id) appear exactly
once and never fall through both lists. `lib/provider-listing-runtime.ts` adapts `ModelRuntime`
to those pure helpers.

**Refresh both provider lists after any auth change** — refreshing one leaves a dual-auth provider
rendered twice.

## Credential storage

- `auth.json` holds **one** credential per provider; `ModelRuntime.logout()` deletes whichever it
  is. Delete routes use `removeStoredCredentialIfType()` to compare and delete under the same file
  lock used by pi's auth storage.
- API-key routes store and remove keys through `AuthStorage`. Status endpoints must never return
  the raw key.
- OAuth/device-code/manual-code flows are streamed by `GET /api/auth/login/[provider]`; manual
  code responses POST back with a short-lived token stored in `globalThis.__piLoginCallbacks`.

## Model discovery & catalog

- `GET /api/models-config/discover` — POST a provider id, fetch its upstream model list (via
  `lib/model-discovery.ts`).
- `GET /api/models-config/catalog` — models.dev pricing presets (`lib/model-catalog.ts`).
- `GET /api/models-config/test` (NOT `/api/models/test/`) — test a configured model/provider;
  `lib/models-cache.ts` keeps results warm.
