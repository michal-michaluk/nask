# Spec: UI Quality Gates for Pi Web (web-agentic example)

**Status:** approved (clarified)
**Project:** `blueprints/web-agentic/example/` (Pi Web — Next.js 16.3.1, React 19.2.4, TypeScript 5, node >= 22.19)
**Goal:** add deterministic UI quality gates to the example: **PACT (ui/backend)**, **Storybook**, **visual regression**, **axe accessibility**, and **CI**. No justfile — all gates as `package.json` scripts.

## Scope — in

1. **Storybook 10** (`@storybook/nextjs`, 10.5.10) — stories for:
   - **AppShell** (top header / shell)
   - **SessionSidebar** (session list)
   - **ChatWindow** + **MessageView** (chat)
   - **FileExplorer** + **FileViewer** (files)
   - **ChatMinimap** (outline)
   No config modals (ModelsConfig/SkillsConfig/PluginsConfig), no ChatInput.
2. **Data strategy: LEAN via PACT stub** — stories get data from the **Pact stub server** (pattern: `web-microfrontend/example/mfe-devices` — `scripts/pact-stub-server.mjs` + `__PACT_MOCK_URL__` base-url indirection). The stub serves the **pact files themselves** (`@pact-foundation/pact` `stubServer()` reading `pacts/*.json`), so contract data and story data are the same source. No live pi, no MSW.
3. **PACT ui/backend** — consumer (browser UI, node:test + `@pact-foundation/pact` 17) ↔ provider (Next.js API routes). **REST only** (sessions, models, skills, files, worktrees, plugins, home, cwd). No SSE, no OAuth/device-code flows. **Local pact files, no broker.**
4. **axe accessibility gate** — deterministic: `@axe-core/playwright` over all stories writes `a11y-report.json` (violations per story); `--strict` flag fails CI. Violations are NOT fixed now — reviewed at the end (O1).
5. **Visual regression** — local: Playwright 1.62 screenshots per story + `pixelmatch` 7.2 against committed baselines. No SaaS.
6. **CI** — GitHub Actions `.github/workflows/ci.yml`, push + PR, Node 22, all gates.
7. All gates as `npm run <script>` (no justfile/Makefile).

## Scope — out

- Live AgentSession/pi inside Storybook
- MSW / hand-written fixture server (stub must serve pact data)
- SSE / OAuth / device-code in PACT contracts
- Pact broker / PactFlow / Chromatic / Percy
- Config modals stories (Q7)
- Changing pi-web source behavior — gates are additive (only addition: API base-url indirection)

## Component → story map

| Area | Components | Story |
|---|---|---|
| Top header / shell | `AppShell.tsx` | `AppShell` |
| Session list | `SessionSidebar.tsx` | `SessionSidebar` |
| Chat | `ChatWindow.tsx`, `MessageView.tsx` | `ChatWindow` (few messages), `MessageView` (user/assistant/toolCall/toolResult) |
| Files | `FileExplorer.tsx`, `FileViewer.tsx` | `FileExplorer`, `FileViewer` |
| Outline | `ChatMinimap.tsx` | `ChatMinimap` |

## PACT REST contract scope (draft — consumer tests define exact interactions)

**Capture strategy (user decision):** the pact file is generated **from real API responses** — a
capture script curls the running Pi Web instance for the endpoint list below and writes
`pacts/pi-web-ui-api.json` + response fixtures (`test/pact/fixtures/`).

- **C2 — pattern + example**: volatile fields (`timestamp`, ids, token counts, `cost`,
  `modelId`, …) are converted to **matchers with example values** (`like`/`eachLike`), not exact
  values — the contract stays realistic (examples from the snapshot) but verifies by type.
- **C3 — one-time snapshot + manual distillation**: captured once (C4), then the contract is
  manually/scripted distilled — trim oversized payloads (session list length, message arrays) to
  a readable minimal contract while preserving pattern+example semantics. Data is rich, so
  distillation trims, it never needs synthetic enrichment.
- **C4 — no re-capture in CI**: `pacts/` and fixtures are committed; CI runs `pact:verify`
  (mocked adapter) + stub-based gates only.

| Endpoint | Data feeds story |
|---|---|
| `GET /api/sessions` | SessionSidebar |
| `GET /api/sessions/[id]` | ChatWindow (messages) |
| `GET /api/files/[...path]` | FileViewer |
| `GET /api/models` | (selector data) |
| `GET /api/agent/running` | (running state) |
| `GET /api/home`, `GET /api/skills`, `GET /api/worktrees` | (secondary) |

**Consumer smoke (cheap contract↔UI proof):** after the stub is up, run the real
`lib/agent-client.ts` against it and assert the whole REST scope parses — no hand-authored
interactions needed.

## Gate matrix

| Gate | Command | Deterministic |
|---|---|---|
| G1 Typecheck (existing) | `node_modules/.bin/tsc --noEmit` | ✓ |
| G2 Lint (existing) | `npm run lint` | ✓ |
| G3 Unit (existing) | `npm test` | ✓ |
| G4 Build (existing) | `npm run build` | ✓ |
| G5 Storybook build | `npm run sb:build` | ✓ |
| G6 axe a11y | `npm run a11y` | ✓ |
| G7 Visual regression | `npm run vr` | ✓ |
| G8 PACT capture + validate | `npm run pact:capture` + `npm run pact:validate` + `node scripts/assert-pact-scope.mjs` (`pact validate` subcommand is not shipped by pact-cli 18.1.1's Rust core — T2 finding; `pact:validate` runs structural checks + a Rust-core stub-parse probe, and a postinstall shim makes `node_modules/.bin/pact validate ./pacts` delegate to it) | ✓ |
| G9 PACT provider verify (mocked adapter) | `npm run pact:verify` | ✓ |
| G10 CI | `.github/workflows/ci.yml` (+ `actionlint` local) | ✓ |

## Constraints

- Storybook 10.5.10 peer-compatible with next ^16 + react ^19 (verified via npm)
- Pact 17.1.2 — Rust core, no JVM; works with node:test
- Keep pi-web `AGENTS.md` rule: never `next build` during dev
- Ports: storybook 6006, pact stub 8090, app 30141 — no clash
- Versions pinned: storybook 10.5.10, @storybook/addon-a11y 10.5.10, playwright ^1.62, @axe-core/playwright ^4.13, pixelmatch ^7.2, @pact-foundation/pact ^17.1.2, @pact-foundation/pact-cli ^18.1.1, concurrently ^10

---

## Implementation Plan

### Available Infrastructure

- Build: npm — `next build --webpack` (G4)
- Test: node:test (`node --experimental-strip-types --test`, G3) + Playwright (new UI gates)
- Lint: eslint flat config + `eslint-config-next` (G2)
- Language: TypeScript 5, Node >= 22.19
- Verification skills available: `review` (umbrella: complexity, tests, arch, security, bugs, backward-compat, spec-coverage), `playwright-cli`, `spec-plan` (this), `initialize-workspace` (`add-e2e` pattern reference)
- Architecture docs: `blueprints/web-agentic/AGENTS.md`, `example/AGENTS.md` (Pi Web dev notes), `docs/arch/*.md` (blueprint docs), `docs/adr/0001-isolate-project-command-environments.md`

### Clarification Decisions

| Issue | Decision |
|---|---|
| Spec location | `example/docs/specs/ui-quality-gates.md` (`docs/specs/` plural, per Q1) |
| Storybook data | LEAN — Pact stub server serving pact files (Q2); pattern from web-microfrontend `mfe-devices` |
| PACT data source | **Curl-capture from running instance** → pact file + fixtures; volatile fields become **pattern+example matchers** (C2); **one-time snapshot, then manual distillation** of oversized payloads (C3); captured once and committed, CI does not re-capture (C4) |
| PACT scope | REST only, local pact files, no broker (Q3) |
| Provider verification | **Mocked adapter only** — route handlers with mocked `session-reader`/`file-access`/models; NOT the full system with local pi (O3 resolved) |
| a11y policy | **No fixes now** — gate writes violations report; list reviewed at the end (O1 resolved) |
| VR determinism | Baselines generated/diffed in CI (linux, pinned Playwright); local `vr --update` (O2 resolved) |
| Visual regression | Local Playwright + pixelmatch, committed baselines (Q4) |
| CI | GitHub Actions, push+PR, Node 22 (Q5) |
| Outline | `ChatMinimap` (Q6) |
| Storybook scope | 5 areas, no config modals, no ChatInput (Q7) |
| Plan format | Light format only — NO Taskfile.yml (user decision) |

### Task Breakdown (light format)

Phases sequential; tasks within phase parallel where noted. File ownership per task to avoid collisions.
Each task carries: **Check** (deterministic `--check` gates) + **Review** (agentic review via the `review` skill — scope: folder, focus: review type).

#### Phase 1 — Scaffold tooling (sequential)

- **T1 `scaffold-tooling`** (executor: general)
  - Goal: add all devDeps + `.storybook/main.ts` (nextjs framework) + `preview.tsx` (globals, viewports, a11y addon) + `package.json` scripts (`sb:dev`, `sb:build`, `a11y`, `vr`, `pact:capture`, `pact:verify`, `pact:stub`) + API base-url indirection in `lib/agent-client.ts` (`globalThis.__PACT_MOCK_URL__`-style hook, additive, default `/api`)
  - Owns: `package.json`, `.storybook/`, `lib/agent-client.ts` (+ its test)
  - IN: spec; OUT: tooling config committed
  - Check: `npm install` clean; `node_modules/.bin/tsc --noEmit`; `npm run sb:build` (spike-proofs Storybook 10 + Next 16)
  - Review: `review` skill — scope: `lib/agent-client.ts` + `package.json`; focus: **backward-compat** (base-url hook must not change runtime behavior when `__PACT_MOCK_URL__` unset; no peer-dep breakage)
  - Issues log: required (esp. any Storybook/Next16 config friction)

#### Phase 2 — PACT contracts (after P1)

- **T2 `capture-contract`** (executor: general)
  - Goal: `scripts/capture-contract.mjs` — starts the Pi Web server (dev or built), curls the
    REST endpoint list, writes `pacts/pi-web-ui-api.json` + response fixtures
    `test/pact/fixtures/*.json`; **pattern+example conversion** for volatile fields (C2); then
    **manual/scripted distillation** pass — trim oversized payloads (session lists, message
    arrays) to a readable minimal contract (C3)
  - Owns: `scripts/capture-contract.mjs`, `pacts/` (committed), `test/pact/fixtures/` (committed)
  - Check: `npm run pact:validate` (structural + Rust-core parse probe; `pact validate` is not shipped by pact-cli 18.1.1 — T2 finding); assert required interactions present (`node scripts/assert-pact-scope.mjs`)
  - Review: `review` skill — scope: `pacts/` + `test/pact/fixtures/`; focus: **spec-coverage** (endpoint list from spec all present; pattern+example matchers applied to volatile fields; distillation documented)
  - Issues log: required — which fields became pattern+example, what distillation trimmed

- **T3 `pact-provider-verify`** (executor: general)
  - Goal: provider verification — `Verifier` from @pact-foundation/pact against Next.js route
    handlers with **mocked adapters** (session-reader, file-access, models-config; no live pi),
    provider states minimal; `npm run pact:verify`
  - Owns: `test/pact/provider-verify.test.mjs`, `test/pact/states/`
  - Check: `npm run pact:verify` green against `pacts/*.json`
  - Review: `review` skill — scope: `test/pact/`; focus: **tests** (adapter mocking is real — no live-pi leakage, provider states cover the contract interactions)
  - Issues log: esp. which adapter boundaries needed mocking

#### Phase 3 — Storybook + pact stub (after P2 — needs pact files)

- **T4 `pact-stub-server`** (executor: general)
  - Goal: `scripts/pact-stub-server.mjs` — `stubServer()` from @pact-foundation/pact reading `pacts/`, port 8090, CORS, `npm run pact:stub`
  - Owns: `scripts/pact-stub-server.mjs`
  - Check: stub starts; `curl http://127.0.0.1:8090/api/sessions` returns pact interaction payload; **consumer smoke** — real `lib/agent-client.ts` against stub, REST scope calls succeed
  - Review: `review` skill — scope: `scripts/pact-stub-server.mjs`; focus: **bugs** (stub serves pact-file semantics, path params exact-match, CORS)
  - Issues log: required

- **T5 `storybook-stories`** (executor: general)
  - Goal: stories for AppShell, SessionSidebar, ChatWindow, MessageView, FileExplorer, FileViewer, ChatMinimap — data served via stub (preview sets `__PACT_MOCK_URL__` → http://127.0.0.1:8090); fixtures minimal, args-driven
  - Owns: `src/` sibling `stories/` (or `components/**/*.stories.tsx`), `.storybook/preview.tsx`
  - Check: `npm run sb:build`; Playwright smoke — every story URL loads with zero console errors
  - Review: `review` skill — scope: stories dir + `.storybook/preview.tsx`; focus: **spec-coverage** (all 7 components from the map present; data comes from stub, not hardcoded)
  - Issues log: required per component (state, async, next/navigation deps)

#### Phase 4 — a11y + visual regression (after P3)

- **T6 `a11y-gate`** (executor: general)
  - Goal: `scripts/a11y.mjs` — Playwright + @axe-core/playwright walks all stories, writes `a11y-report.json` (violations per story); exits 0 by default, `--strict` fails CI (O1)
  - Owns: `scripts/a11y.mjs`, `a11y-report.json` (generated, committed as evidence)
  - Check: `npm run a11y` green (report generated)
  - Review: `review` skill — scope: `a11y-report.json`; focus: **pragmatic** (violations classified fix/allowlist/accept for the final O1 review)
  - Issues log: required

- **T7 `vr-gate`** (executor: general)
  - Goal: `scripts/vr.mjs` — Playwright screenshot per story, `pixelmatch` vs `test/visual/baselines/`; baselines generated/diffed in **CI (linux)**; local `vr --update` writes baselines (O2)
  - Owns: `scripts/vr.mjs`, `test/visual/` (baselines committed)
  - Check: `npm run vr` green (baselines written + committed)
  - Review: `review` skill — scope: `test/visual/` + `scripts/vr.mjs`; focus: **tests** (baselines meaningful — not blank/trivially-passing; threshold sane)
  - Issues log: required

#### Phase 5 — CI (after P4)

- **T8 `ci-workflow`** (executor: general)
  - Goal: `.github/workflows/ci.yml` — jobs: gates (G1–G4), storybook (G5), a11y (G6), vr (G7), pact (G8+G9); Node 22, push+PR; vr job generates baselines on linux so images are deterministic; **no capture job in CI** (C4)
  - Owns: `.github/workflows/ci.yml`
  - Check: `actionlint` (or yaml parse) clean; every CI command locally green in a clean checkout dir
  - Review: `review` skill — scope: `.github/workflows/ci.yml`; focus: **arch** (jobs map 1:1 to gate matrix G1–G10; no capture in CI; caching sane)
  - Issues log: required

#### Phase 6 — Integration + docs (after P5)

- **T9 `integration-run`** (executor: general)
  - Goal: run full gate suite in order (G1→G9) from clean state; update `docs/arch/quality-gates.md` with G5–G10 rows + gate rules; update `AGENTS.md` example section with new scripts
  - Owns: `docs/arch/quality-gates.md`, `AGENTS.md` (blueprint)
  - Check: all gates green in sequence; `git diff --exit-code` after docs-only pass
  - Review: `review` skill — scope: whole change set (example + docs/arch); focus: **spec-coverage** (implementation vs `docs/specs/ui-quality-gates.md` — every scope item and gate present; O1/O2/O4 decisions honored)
  - Issues log: required

### Spec Corrections Applied

- Moved from `docs/spec/` to `docs/specs/` per Q1
- Data strategy rewritten: MSW → Pact stub server (pact files as data source) per Q2
- PACT data source: hand-authored consumer interactions → **curl-capture from live instance**
  (C1: provider-curated contract accepted as-is, both sides exist); volatile fields →
  **pattern+example matchers** (C2); **one-time snapshot + manual distillation** of oversized
  payloads (C3/C4)
- Provider verification: full-system with live pi → **mocked adapter only** (O3 resolved)
- a11y: gate reports violations, **no fixes now** — list reviewed at the end (O1 resolved)
- VR determinism: CI-linux baselines + local `vr --update` (O2 resolved)
- Added consumer smoke (real `lib/agent-client.ts` vs stub) as cheap contract↔UI proof
- Storybook scope narrowed (no config modals, no ChatInput) per Q7
- Outline mapped to ChatMinimap per Q6

### Issues & Resolutions

| Task | Issue | Fix |
|---|---|---|
| T1 | `.storybook/main.ts` is loaded as ESM (file:// URL) — no `__dirname`; the `@storybook/nextjs` preset rebuilds `resolve.alias` as an object after this hook runs, so alias-based overrides are unreliable | config dir resolved from `import.meta.url`; story mocks wired via `NormalModuleReplacementPlugin` (raw request match, runs before resolution — see T5); base-url indirection in `lib/agent-client.ts` (`getApiBaseUrl()`, default `""` → `/api`) is additive — runtime unchanged when `__PACT_MOCK_URL__` is unset, unit-tested both modes |
| T2 | `pact validate` subcommand missing from pact-cli 18.1.1's Rust core (G8 as written cannot run) | G8 amended: `npm run pact:validate` (structural checks + Rust-core stub-parse probe, `scripts/pact-validate.mjs`) + `node scripts/assert-pact-scope.mjs`; postinstall shim (`scripts/install-pact-shim.mjs`) makes `node_modules/.bin/pact validate ./pacts` delegate to the validator. Distillation depth decided in-script (O5): `LIMITS` — sessions ≤ 3, messages ≤ 2, file content snippet, map keys capped, long strings truncated; 73 C2 pattern+example matchers applied to volatile fields |
| T3 | provider verification must never touch live pi or `~/.pi` state; the pact records no provider states | real Next.js route handlers served in-process (`test/pact/route-server.mjs`) with the adapter layer mocked (`test/pact/mocks/`: session-reader, rpc-manager, file-access, worktree, models/skills, pi SDK — all fixture-backed); default "all fixtures present" state primed and the same setters wired as Verifier `stateHandlers` so interactions can be parametrized later (states documented in `test/pact/states/README.md`) |
| T4 | Pact 17 in-process `stubServer()` matching semantics uncertain for exact path+query interactions (O4) | standalone Rust stub binary spawned instead (`pact stub --dir pacts --port 8090 --cors`) — the same engine the verifier uses, so matching is authoritative (machine-specific `/api/files/Users/.../AGENTS.md?type=read`); reuses `findRealPactBin()` from the pact-validate probe; SIGTERM teardown waits for child exit (no orphans), exits 1 promptly if the stub never becomes ready |
| T5 | full component rendering against the exact-match stub is impossible for every story — ChatWindow's live agent-session lifecycle endpoints (SSE, POST commands) are not in the contract and would 404, failing the zero-console-error smoke gate; AppShell's real SessionSidebar cwd flow hits worktrees/project-trust/file-list endpoints the stub does not serve; Storybook 10 strips custom parameters from `storybook-static/index.json`, so per-story metadata must live in the gates | shallow mocks via `NormalModuleReplacementPlugin` (`mocks/useAgentSession.story.tsx` returns pact-recorded session/message shapes and never intercepts fetch; `mocks/SessionSidebar.story.tsx` is a stub-driven stand-in); per-story viewport + expected-404 metadata mirrored in `sb-smoke.mjs`/`vr.mjs` `STORY_META` in sync with story `parameters` |
| T6 | axe must scan the story DOM, which Storybook renders inside an iframe | visit `iframe.html?id=<id>&viewMode=story` directly (the story page IS the page — no cross-frame context); explicit pinned axe tag set; a story that cannot load/analyze fails BOTH modes (incomplete report = gate integrity failure); per-story violations recorded (rule, impact, selectors) with `--strict` as opt-in failure (O1 — report-only default) |
| T7 | (a) VR determinism across runs/machines — fonts, animations, async settles, device scale, page height can all shift pixels; (b) FileExplorer has no distinguishing content — the contract records no `GET /api/files/{cwd}?type=list` interaction, so both FileExplorer stories 404 at the exact-match stub and render the same built-in error state | (a) pinned chromium, `deviceScaleFactor: 1`, viewport-sized captures (no fullPage), reduced-motion + injected animation kill-switch, `networkidle` + `document.fonts.ready` + fixed settle window; 0.15% diff-ratio threshold chosen after measuring inter-run jitter (max observed ~0.0x%) — see `scripts/vr.mjs`; (b) the two 404s are declared as `allowed404` in the story `parameters` + `sb-smoke.mjs` `STORY_META` (every other console/page error still fails) — mirrors the stub's exact-match assertion; the missing `type=list` interaction is tracked as O6 |
| T8 | (a) playwright's npm postinstall downloads ~170 MB of browser into every CI job (F2); (b) when the VR freshness gate fails, the regenerated captures are lost with the failed job (F5) | (a) `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1` env for all jobs — only `ui-gates` installs chromium explicitly (`npx playwright install --with-deps chromium`; verified the CLI ignores that env var); (b) upload `test/visual/current/` as a diagnostic artifact on job failure |
| T9 | G4 `next build` pollutes `.next/` and breaks `npm run dev` (example `AGENTS.md` rule) — it cannot join a local composite chain | `gate:all` = G1+G2+G3+G5+G6+G7+G8+G9 (`tsc --noEmit` → lint → test → `sb:build` → `a11y` → `vr` → `pact:validate` + scope → `pact:verify`); G4 stays the CI `build` job (clean checkout); `docs/arch/quality-gates.md`, `AGENTS.md`, `docs/arch/index.md` extended G1–G10. All gates green from clean state: 589 unit tests pass, 19 stories, VR max diff 0.0035% (threshold 0.15%), pact 9/9 interactions verified |

### Open Topics

- **O4 — pact stub vs `stubServer()` API**: Pact 17 `stubServer()` reads pact files but `GET /api/files/[...path]` path params must be exact-match interactions — T2/T4 must agree on interaction query/path shapes. → resolved in T4: capture records exact paths from the live instance, and the standalone Rust stub binary enforces exact-match path + query.
- **O5 — contract distillation depth**: how far to trim the snapshot (which arrays to keep full, which to cut to 1–2 items) is a judgment call in T2 — decided in-script via `LIMITS` (sessions ≤ 3, messages ≤ 2, file snippet, capped map keys, truncated strings), documented in the T2 row.
- **O6 — FileExplorer directory-listing gap (T7)**: the capture snapshotted only `GET /api/files/.../AGENTS.md?type=read`; no `GET /api/files/{cwd}?type=list` interaction exists, so the exact-match stub 404s and both FileExplorer stories render the component's built-in error state (identical visuals → weak VR signal). The stories + `sb-smoke.mjs` declare those 404s as expected (`allowed404`). To close: extend the capture with a `type=list` interaction (real allowed cwd during capture + re-distillation), or accept the gap (the stories still prove graceful degradation on a contract gap).

### Verification Skill Gaps

- No `review-pact` skill — PACT consistency review (contracts vs spec) falls to a nested agentic-review gate in T2/T3.
- No dedicated visual-regression skill — T7 is custom; `playwright-cli` skill covers the Playwright mechanics.
