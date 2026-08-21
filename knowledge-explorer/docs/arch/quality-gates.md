# Quality gates

Every architectural rule in this blueprint has a deterministic gate. Run them in this order —
fast feedback first.

| Gate | Command | Enforces |
|------|---------|---------|
| G1 TypeScript | `node_modules/.bin/tsc --noEmit` | no type errors across app/components/hooks/lib |
| G2 Lint | `npm run lint` | Next.js + React ESLint rules |
| G3 Unit | `npm test` | `node --experimental-strip-types --test` over app/components/hooks/lib/public tests |
| G4 Build | `npm run build` | production-compilable output (webpack) — CI/clean-checkout only |
| G5 Storybook build | `npm run sb:build` | `storybook-static/` compiles — every story renders |
| G6 axe a11y | `npm run a11y` | walks all stories with `@axe-core/playwright`, writes `a11y-report.json`; report-only (O1) — `a11y:strict` fails on violations |
| G7 Visual regression | `npm run vr` | pixelmatch against `test/visual/baselines/`; linux CI determinism (O2); local `vr --update` writes baselines |
| G8 PACT capture + validate | `npm run pact:capture` (manual snapshot) + `npm run pact:validate` + `node scripts/assert-pact-scope.mjs` | contract structurally valid + Rust-core parseable; every spec endpoint covered; C2 matchers present (C4: CI never re-captures) |
| G9 PACT provider verify | `npm run pact:verify` | route handlers satisfy the committed contract — mocked adapters only, no live pi |
| G10 CI | `.github/workflows/ci.yml` | jobs map G1–G9; VR baseline freshness on linux (O2) |

> **G8 note (T2 finding):** `pact validate` is not shipped by pact-cli 18.1.1's Rust core.
> `npm run pact:validate` runs structural checks + a Rust-core stub-parse probe
> (`scripts/pact-validate.mjs`), and the postinstall shim makes
> `node_modules/.bin/pact validate ./pacts` delegate to it.

## Gate rules

- **G1 and G3 are the dev loop** — run them continuously; both are fast and need no build.
- **G5/G6/G7 are the Storybook UI gates** — `a11y` and `vr` consume `storybook-static/`, so run
  them in sequence after `sb:build` (G5 → G6 → G7) whenever UI changes.
- **`gate:all` runs the full deterministic matrix** — chains G1 + G2 + G3 + G5 + G6 + G7 + G8 + G9
  in matrix order (`tsc --noEmit` → lint → test → sb:build → a11y → vr → pact:validate + scope
  → pact:verify). **G4 (`next build`) is deliberately excluded** — it pollutes `.next/` and
  breaks `npm run dev` (example `AGENTS.md`); G4 is the CI `build` job and runs only in a clean
  checkout.
- **G4 never runs during dev** — `next build` pollutes `.next/` and breaks `npm run dev`.
- **G8 is a manual snapshot gate** — `pact:capture` curls a running instance and rewrites
  `pacts/` + `test/pact/fixtures/`. Per C4 the contract is committed and CI **never re-captures**;
  CI validates + verifies only. Run `pact:capture` only when the API surface genuinely changes,
  then re-run `pact:validate` + `assert-pact-scope` + `pact:verify`.
- **G6 is report-only (O1)** — `npm run a11y` exits 0 and writes `a11y-report.json` (violations
  per story as evidence); violations are reviewed, not auto-failed. `npm run a11y:strict` exits
  non-zero on any violation — opt-in CI hardening, not part of `gate:all`.
- **G7 baselines are linux-deterministic (O2)** — baselines are generated and diffed on CI linux
  with a pinned Playwright browser; locally `npm run vr -- --update` writes baselines, but CI
  fails if regenerated baselines drift from the committed set (freshness gate).
- **G2 before G4**: lint failures surface import/React rule violations earlier than the build.
- The example's own `AGENTS.md` documents the gates for the generated project; keep the table
  in sync when adding a gate.

## What each gate catches (examples from the reference app)

- **G1**: SDK type churn — pi types change between releases (`pi-types.ts` absorbs it); broken
  route handler signatures.
- **G2**: missing hook deps, forbidden `any`, unused imports after refactors.
- **G3**: security regressions in `path-security` / `request-security`, provider-listing
  duplicates (dual-auth providers), toolCall normalization, worktree path handling on Windows.
- **G4**: webpack/bundling issues, serverExternalPackages misconfiguration, CSS/PostCSS errors.
- **G5**: story or `.storybook/` config errors, addon incompatibilities, render-time crashes in
  any story (the whole tree must compile).
- **G6**: axe-detectable WCAG violations per story (color contrast, landmarks, missing labels)
  — recorded as committed evidence, triaged per O1.
- **G7**: unintended visual drift — layout, fonts, theme, or data-shape changes against the
  committed baselines.
- **G8**: malformed or out-of-scope pact files, missing REST endpoints from the spec scope,
  missing C2 `like`/`eachLike` matchers on volatile fields.
- **G9**: API response drift — Next.js route handlers must satisfy the committed contract
  (with mocked session-reader/file-access/models adapters, no live pi).
- **G10**: the whole matrix in CI on Node 22 (push + PR), plus the VR baseline-freshness gate
  on linux.

## Adding a gate

1. Add the command to the project's `package.json` scripts and to the table above; add it to the
   `gate:all` chain too, unless it is CI-only (like G4) or manual (like `pact:capture`).
2. Wire it into CI (`.github/workflows/`) as a separate job so failures isolate.
3. Prove it fails on a broken change before relying on it (a gate that never fails is theater).
