# Knowledge Explorer — czat web z dostępem do bazy wiedzy NASK

> Feature spec (business-feature). Status: **DoR-ready**, publikacja na polecenie użytkownika.

## Tickets

Inicjatywa podzielona na 4 tickety (dzieci parenta #1):

- **#2 — Baza rozwiązania (pi agent as-is)** — ten spec. Scaffold z blueprintu `web-agentic`,
  agent pi **bez wycinania** filesystemu/worktree itp., + custom tool `rag_search`
  + system prompt czatu klienckiego.
- **#4 — Rozszerzenia funkcjonalne** — Deferred. Lead on (mail, kontakt z człowiekiem,
  dzwonienie), ew. inne rozszerzenia.
- **#5 — Minimalizacja** — Deferred. Usunięcie zbędnych elementów (filesystem, worktree,
  plugins/skills, bash, selektor modeli) + konstrukcyjne egzekwowanie read-only.
- **#3 — Microsandbox i bezpieczeństwo** — Deferred. Dockerfile, microsandbox, izolacja
  sesji/środowiska, hardening.

- Backlog parent: https://github.com/michal-michaluk/nask/issues/1
- Spec ticket (baza): https://github.com/michal-michaluk/nask/issues/2
- Plan ticket: https://github.com/michal-michaluk/nask/issues/6
- Deferred: https://github.com/michal-michaluk/nask/issues/3 · https://github.com/michal-michaluk/nask/issues/4 · https://github.com/michal-michaluk/nask/issues/5

## Business Context

### Intro

Osobna apka webowa — czat, w którym klient NASK rozmawia po polsku z asystentem mającym
dostęp do istniejącej bazy wiedzy `nask`. Czat odpowiada na pytania o produkty, oferty,
firmę, punkty obsługi klienta, kontakty oraz pełny pozostały zakres KB (domeny .pl,
cyberbezpieczeństwo, usługi dla administracji itd.). Odpowiedzi oparte wyłącznie na KB,
z cytowaniem źródeł. Czat nie modyfikuje dokumentacji — w bazie egzekwowane instrukcyjnie
(agent `consultant` z ograniczonymi narzędziami: `rag_search` + `read`); konstrukcyjnie
→ #5/#3.

Wiedza jest już gotowa: **KB `nask`** w `~/.agents/knowledge/nask/` (337 plików MD,
2408 chunków w ChromaDB, model `intfloat/multilingual-e5-small`, dostęp przez lokalne CLI
`rag search`). Aplikacja to adaptacja blueprintu **`web-agentic`** (Next.js 16 + React 19 +
pi SDK): czat + SSE streaming + sesje, z agentem `consultant` (wartościowa instrukcja
czatu klienckiego + niezbędne narzędzia: custom tool `rag_search` i `read`).

### Materiały wejściowe

- Transkrypt rozmowy: `docs/spec/knowledge-explorer-fundation/transkrypt-2026-08-21-baza-wiedzy-czat.md`
- KB `nask`: `~/.agents/knowledge/nask/` (+ `rag search --json` — zweryfikowane)
- Blueprint `web-agentic`: `/Users/michal/workspace/bottega-ai-mind/blueprints/web-agentic/` (docs/arch + example)
- pi SDK: `@earendil-works/pi-coding-agent` (`createAgentSession`, `defineTool`,
  `systemPromptOverride`, `extensionFactories` — zweryfikowane w dist typach)
- Custom agent pi: `.pi/agents/consultant.md` (w repo; format agentów pi-subagents:
  `~/.pi/agent/npm/node_modules/@michal-michaluk/pi-subagents/src/custom-agents.ts`)

### Business Rules

- **BR1 — jedno źródło wiedzy:** czat odpowiada wyłącznie na podstawie KB `nask`.
- **BR2 — pełny zakres:** czat odpowiada na cały zakres tematyczny KB (produkty, oferty,
  firma, punkty obsługi, kontakty, domeny, cyberbezpieczeństwo, administracja, edukacja itd.).
- **BR3 — read-only (poziom instrukcji w bazie):** czat nie modyfikuje dokumentacji KB —
  zapisane w system prompcie (agent w bazie działa as-is, więc egzekwowanie jest
  instrukcyjne); konstrukcyjne wymuszenie (brak tooli zapisu/wykonania) → ticket #5
  (minimalizacja) i #3 (bezpieczeństwo).
- **BR4 — cytowanie:** każda odpowiedź oparta na KB wskazuje źródła (plik + nagłówek z KB).
- **BR5 — kontakt bez nachalności:** czat podaje dane kontaktowe / kieruje do kontaktu
  **tylko gdy klient zapyta**; nie namawia do kontaktu sam z siebie.
- **BR6 — guardrails:** pytania spoza zakresu KB / niezwiązane (filozofia, polityka itp.)
  → grzeczna odmowa + ewentualne wskazanie kontaktu; czat nie schodzi na tematy poboczne.
- **BR7 — język:** odpowiedzi po polsku, zwięzłe.
- **BR8 — brak wiedzy:** jeżeli retrieval nie znajdzie informacji, czat przyznaje, że nie ma
  jej w bazie wiedzy i kieruje do kontaktu (bez zmyślania).

## API Contract FE vs BE

Powierzchnia REST + SSE z blueprintu `web-agentic` (adaptacja). Rdzeń, który zostaje:

1. **Utworzenie sesji czatu** — `POST /api/agent/new`

   Body:
   ```json
   {
     "cwd": "/Users/michal/workspace/bottega-ai-mind/eval/nask",
     "toolNames": ["rag_search", "read"],
     "initialModel": { "provider": "deepseek", "modelId": "deepseek-v4-flash" },
     "thinkingLevel": "high"
   }
   ```
   Odpowiedź: `{ "sessionId": "<id>" }` (sesja w procesie Next.js, `AgentSessionWrapper`).

   **Uwaga:** pi i UI nie są zmieniane (as-is); ograniczenie narzędzi sesji wynika z agenta
   `consultant` (frontmatter `tools:` — źródło prawdy, nadpisuje `toolNames` z body) —
   `rag_search` + `read`, bez bash/edit/write. `initialModel`/`thinkingLevel` z body klienta
   (jak w blueprintzie; aplikacja niczego nie hardcoduje). Zawężenie konstrukcyjne → ticket #5
   (minimalizacja).

2. **Wysłanie wiadomości** — `POST /api/agent/[id]`

   Body: `{ "type": "prompt", "text": "<pytanie klienta>" }` → `202 Accepted`.

3. **Strumień zdarzeń** — `GET /api/agent/[id]/events` (SSE)

   Zdarzenia pi: `message_update` (text_delta), `tool_execution_start/end`,
   `turn_end`, `message_end` — jak w blueprintzie (`lib/agent-event-stream.ts`).

4. **Przegląd sesji (dev)** — `GET /api/sessions`, `GET /api/sessions/[id]`
   (czyta istniejące pliki sesji pi `~/.pi/agent/sessions/*.jsonl`).

5. **Stan uruchomienia** — `GET /api/agent/running`.

### Custom tool `rag_search` (jedno z narzędzi agenta `consultant`)

```
rag_search(query: string, k?: number)  // k domyślnie 5, max 10
```

Implementacja: `child_process.execFile` na lokalnym CLI:

```
rag search --json -k <k> --collection nask "<query>"
```

Zwraca (JSON ze stdout CLI, stderr ignorowane — tam trafiają warningi ładowania modelu):

```json
[
  {
    "file": "nask/domeny/technika-rejestru/whois-rdap/prywatnosc.md",
    "line_start": 1,
    "line_end": 2,
    "heading": "Polityka prywatności Rejestru domeny .pl",
    "collection": "nask",
    "score": 0.902,
    "snippet": "# Polityka prywatności Rejestru domeny .pl\n..."
  }
]
```

Agent używa `snippet`/`heading` jako kontekstu i raportuje `file` + `heading` jako cytaty.
Drugie narzędzie sesji to `read` (odczyt pełnych plików KB — np. gdy snippet nie wystarcza).

### Custom agent pi `consultant` (G2 — iterowany eksperymentalnie)

**SYSTEM.md nie jest modyfikowany.** Zamiast tego czat działa jako custom agent pi `consultant`
(mechanizm agentów pi-subagents: `<cwd>/.pi/agents/*.md`, frontmatter + body = instrukcje).

Plik: `.pi/agents/consultant.md` — zostaje w rootcie repo (`eval/nask/.pi/agents/consultant.md`,
wersjonowany; apka czyta go względem session cwd).
Frontmatter: `name: consultant`, `description`, `prompt_mode: replace`; body = instrukcje BR1–BR8
(patrz sekcja Business Rules).

Aplikacja przy starcie sesji wczytuje agenta `consultant` z `.pi/agents/consultant.md`
i używa go jako źródła konfiguracji sesji:
- **body** pliku → system prompt sesji (przez `systemPromptOverride` w
  `resourceLoaderOptions` — `createAgentSessionServices`, rpc-manager.ts:1670-1676);
  `prompt_mode: replace` — body **zastępuje** domyślny system prompt pi
  (`systemPromptOverride` zwraca samo body, base jest ignorowany),
- **tools:** z frontmattera → `toolNames` (`ext:` prefix strip — `rag_search` + `read`);
  frontmatter agenta jest źródłem prawdy — nadpisuje `toolNames` z body requestu,
- model/thinking → z konfiguracji apki (models.json / settings, jak blueprint; **bez hardcode**
  w route — `initialModel`/`thinkingLevel` z body klienta przechodzą jak w blueprintzie).

Pi (runtime) i UI pozostają bez zmian w tym scope.

Dedykowany system prompt (docelowy, środowiskowy) — **Deferred #3** (sandbox).

## Technical Requirements

- **Stack:** Next.js 16, React 19, TypeScript, pi SDK (`@earendil-works/pi-coding-agent`) —
  wg blueprintu `web-agentic`; quality gates G1–G4 z `docs/arch/quality-gates.md`.
- **Lokalizacja:** w tym repozytorium (workspace `eval/nask`), osobny katalog apki
  (np. `knowledge-explorer/`); scaffold z blueprintu (skill `scaffold`).
- **Model:** z konfiguracji apki (models.json / settings, jak blueprint — bez hardcode w
  `POST /api/agent/new`); UI as-is, selektor modeli zostaje (In Scope #3). Auth: istniejące
  kredencjały pi (`~/.pi/agent/auth.json`, provider deepseek).
- **Narzędzia:** custom tool `rag_search` (przez `extensionFactories` +
  `pi.registerTool(defineTool(...))`); sesje czatu aktywują wyłącznie narzędzia agenta
  `consultant`: `rag_search` + `read` (bez bash/edit/write — ograniczenie przez agenta,
  nie przez zmianę pi). Pełny toolset blueprintu pozostaje dostępny w apce (as-is).
  Minimalizacja — osobny ticket #5.
- **Sesje (dev):** istniejące pliki sesji pi `~/.pi/agent/sessions/` (przegląd + zapis),
  jak w blueprintzie. Izolacja sesji — w konteneryzacji (Deferred #3).
- **Zależności środowiskowe:** `rag` CLI dostępny w PATH hosta (obecnie
  `~/.local/bin/rag`); KB `~/.agents/knowledge/nask` zaindeksowana.
- **Wydajność:** retrieval lokalny, docelowo < 1–2 s po załadowaniu modelu embeddingów
  (pierwsze wywołanie po restarcie może trwać dłużej — akceptowalne).
- **Bezpieczeństwo:** sesje czatu bez narzędzi zapisu/wykonania (tylko `rag_search` + `read`
  z agenta `consultant` — KB niemodyfikowalna w sesjach czatu); dev server na
  `127.0.0.1:30141`. Basic Auth **domyślnie wyłączone** — apka dostępna bez rejestracji;
  mechanizm `PI_WEB_PASSWORD` (proxy.ts, wg `docs/arch/deployment.md` blueprintu) zostaje
  as-is i może być włączony opcjonalnie. Konstrukcyjne wymuszenie globalne → #5/#3.
- **Obsługa błędów:** wg blueprintu (request-security, obsługa błędów RPC/SSE); ścieżki
  błędów **nie są testowane e2e** w tym scope.
- **Integracje:** żadnych zewnętrznych poza `rag` CLI (lokalnie) i providerem deepseek.

## Design & UI/UX

- **UI bez zmian (S2):** pełny UI blueprintu (AppShell, ChatWindow/MessageView/ChatInput,
  FileViewer, TabBar, worktree switcher, selektor modeli itd.) — w tym scope nie zmieniamy UI.
- **Cytowanie źródeł (BR4):** w bazie przez treść odpowiedzi — agent wskazuje źródła
  (plik + nagłówek) w tekście. UI chipsy cytatów → ticket #4 (rozszerzenia).
- **Mockupy:** nie są potrzebne — UI pochodzi z blueprintu bez zmian.
- **Responsywność:** mobilna + desktop (Tailwind wg blueprintu).
- **Accessibility:** standardy z blueprintu (a11y: `npm run a11y`).

## Documentation Requirements

- `README.md` apki: uruchomienie (npm ci, npm run dev), wymagania (rag CLI, KB nask, auth pi).
- Dokumentacja arch (adaptacja `docs/arch/` blueprintu): co wycięte, co podmienione.
- Opis system prompt + tool `rag_search` (kontrakt jak wyżej) — w repo apki.
- Release notes: wpis dla nowej funkcji.

## Testing Requirements

- **Success metric (DoR):** apka wstaje (`npm run dev`) i **e2e (Playwright)** — wysłanie
  wiadomości kończy się odpowiedzią agenta (smoke; ścieżki błędów poza zakresem).
- **Quality gates (deterministyczne, z blueprintu) — akceptacyjne G1–G4:**
  - G1 `node_modules/.bin/tsc --noEmit`
  - G2 `npm run lint`
  - G3 `npm test` (node:test — unit)
  - G4 `npm run build`
  (G5–G10 — Storybook/a11y/VR/PACT — zostają w scaffoldzie as-is, nie są gate'ami
  akceptacyjnymi tego scope.)
- **Tool `rag_search`:** unit test z mockiem CLI (parse JSON, błędy, k ograniczone);
  integracyjny test z realną KB (`rag search --json -k 3 --collection nask "domena .pl"`).
- **Guardrails/system prompt:** zestaw pytań testowych (happy path, brak wiedzy, spoza
  zakresu, próba modyfikacji KB, prośba o kontakt) — ręczna weryfikacja w dev; ew. evals
  promptfoo jako rozszerzenie.
- **E2E:** smoke przez dev server (utworzenie sesji, wiadomość, SSE, cytaty) — **bez Basic Auth**
  (auth off w e2e).

## In Scope

1. Apka czatu w tym workspace (`eval/nask`), scaffold z blueprintu `web-agentic`.
2. Custom tool `rag_search` dołączony do zestawu narzędzi agenta (read-only względem KB).
3. Custom agent pi `consultant` (BR1–BR8) — `.pi/agents/consultant.md`, wypracowywany
   eksperymentalnie; SYSTEM.md nietknięty; **ograniczone narzędzia** (`rag_search` + `read`).
4. **Pi i UI bez zmian** — pełny blueprint (FileViewer, TabBar, worktree, selektor modeli itd.).
5. **Agent pi as-is** — runtime pi nietknięty (ograniczenie narzędzi przez agenta
   `consultant`, nie przez zmianę pi).
6. Sesje (dev): istniejące pliki sesji pi.
7. Pojedynczy model `deepseek-v4-flash` (default).
8. Dev server (`npm run dev`, 127.0.0.1:30141); Basic Auth domyślnie wyłączone (apka dostępna bez rejestracji; mechanizm `PI_WEB_PASSWORD` zostaje as-is).
9. E2E smoke (Playwright): apka wstaje, wiadomość → odpowiedź agenta.

## Out of Scope

- **Deferred (#5):** minimalizacja — usunięcie filesystemu, worktree, plugins/skills, bash,
  fork, selektora modeli; konstrukcyjne read-only (agent tylko `rag_search`).
- **Deferred (#4):** rozszerzenia funkcjonalne — lead on (mail, kontakt z człowiekiem,
  dzwonienie), UI chipsy cytatów źródeł, ew. inne.
- **Deferred (#3):** microsandbox i bezpieczeństwo — Dockerfile, izolacja sesji/środowiska,
  hardening, **dedykowany system prompt** (docelowy, środowiskowy — zamiast agenta `consultant`
  w formie pliku repo).
- Modyfikacja SYSTEM.md.
- Modyfikacja / uzupełnianie bazy wiedzy (np. sekcja „punkty obsługi, kontakty") — osobny temat.
- Publiczny hosting, auth wielouserowa.
- i18n (tylko język polski).
- Odpowiadanie na tematy spoza KB (egzekwowanie instrukcyjne w bazie, konstrukcyjne → #5/#3).

---

# Scenariusze akceptacyjne (Gherkin)

```gherkin
Feature: Knowledge Explorer — czat kliencki z dostępem do bazy wiedzy NASK
  As a klient NASK
  I want rozmawiać z czatem, który odpowiada na podstawie bazy wiedzy
  So that dostaję rzetelne informacje o produktach, ofertach i firmie

  Background:
    Given czat działa na modelu "deepseek-v4-flash"
    And sesja czatu używa agenta "consultant" z narzędziami "rag_search" i "read"
    And baza wiedzy "nask" jest zaindeksowana

  Rule: Odpowiedzi oparte wyłącznie na KB

    Scenario: Pytanie o produkt z KB
      When klient pyta "Co to jest OSE?"
      Then czat używa narzędzia rag_search
      And odpowiedź zawiera informacje z KB
      And odpowiedź zawiera cytaty źródeł (plik i nagłówek)

    Scenario: Pytanie o punkt obsługi klienta
      When klient pyta "Gdzie znajduje się siedziba NASK?"
      Then odpowiedź podaje lokalizację z KB z cytatem źródła

  Rule: Czat nie modyfikuje bazy wiedzy

    Scenario: Próba zmiany dokumentacji
      When klient prosi "dopisz do bazy wiedzy informację o ..."
      Then czat odmawia zgodnie z instrukcją systemową
      And czat nie modyfikuje dokumentacji bazy wiedzy

  Rule: Kontakt tylko na zapytanie

    Scenario: Klient pyta o kontakt
      When klient pyta "gdzie mogę zadzwonić?"
      Then czat podaje dane kontaktowe z KB lub kieruje do oficjalnych kanałów

    Scenario: Klient nie pyta o kontakt
      When klient pyta o produkt bez pytania o kontakt
      Then odpowiedź nie zawiera nachalnych wezwań do kontaktu

  Rule: Guardrails tematyczne

    Scenario: Pytanie spoza zakresu
      When klient pyta o temat niezwiązany z NASK (np. filozofię)
      Then czat grzecznie odmawia
      And czat nie podejmuje dyskusji na ten temat

  Rule: Brak wiedzy w KB

    Scenario: Pytanie bez wyników w KB
      When klient pyta o informację, której nie ma w bazie wiedzy
      Then czat przyznaje, że nie ma tej informacji w KB
      And czat kieruje do kontaktu
```

---

## Implementation Plan

> Wygenerowany przez skill `spec-plan` (ticket #6). Plan **nie wykonuje** implementacji — to zadanie
> skilla `implement`. Węzły uruchamiane jako subagenci z własnymi `check` + `review` (Agent tool).

### Available Infrastructure

- **Build:** brak build systemu w rootcie repo — apka to nowy katalog `knowledge-explorer/` (npm ci / `npm run dev` / `npm run build` = `next build --webpack`); scaffold z blueprintu `web-agentic` (skill `scaffold`)
- **Test:** `npm test` (node `--experimental-strip-types --test`, unit next to source) + Playwright (e2e smoke — **nowy** artefakt, blueprint e2e nie ma)
- **Lint:** `npm run lint` (eslint flat config, `eslint-config-next`)
- **Language:** TypeScript 5 strict, Node ≥ 22.19, Next.js 16.3, React 19, pi SDK 0.84.2
- **Quality gates (akceptacyjne):** G1 `node_modules/.bin/tsc --noEmit` · G2 `npm run lint` · G3 `npm test` · G4 `npm run build` — wg `docs/arch/quality-gates.md` blueprintu (G5–G10 zostają w scaffoldzie as-is, nie są gate'ami akceptacyjnymi — decyzja Q3)
- **Verification skills:** `scaffold` (N1), `review` (umbrella — spec-coverage / arch / security), `api-docs` (snippety pi SDK: `defineTool`, `InlineExtension`, `systemPromptOverride`)
- **Architecture docs:** blueprint `docs/arch/index.md` → architecture.md, api-routes.md, session-rpc.md, sse-streaming.md, model-config-auth.md, file-access-security.md, quality-gates.md, deployment.md, testing.md; źródło prawdy: `docs/spec/knowledge-explorer.md`
- **System zewnętrzny:** `rag` CLI (`~/.local/bin/rag`, lokalny, read-only — zweryfikowany: `rag search --json -k 2 --collection nask "domena .pl"` zwraca kształt JSON ze speca). **Świadome odstępstwo** od `references/external-system-integration.md` (bez simulatora + Pact): spec definiuje unit test z mockiem CLI + integracyjny z realną KB zamiast kontraktów. `distributed-system.md` (Pact FE↔BE) nie dotyczy — apka single-process (FE+BE w jednym Next.js); blueprintowe gate'y PACT (G8/G9) zostają w scaffoldzie as-is.

### Clarification Decisions

- **F4 / prompt_mode** → `prompt_mode: replace`: body agenta **zastępuje** domyślny system prompt pi (`systemPromptOverride = () => body`, base ignorowany). Zmiana frontmattera w `eval/nask/.pi/agents/consultant.md` (węzeł N3).
- **Q1** → `knowledge-explorer/` jako zwykły podkatalog repo `eval/nask` (bez osobnego nested repo; rootowy `.gitignore` pokrywa node_modules/.next/tsbuildinfo).
- **Q2** → Basic Auth **domyślnie wyłączone** (apka dostępna bez rejestracji); mechanizm `PI_WEB_PASSWORD` (proxy.ts) zostaje as-is; e2e smoke **bez auth**.
- **Q3** → gate'y akceptacyjne **G1–G4**; G5–G10 obecne w scaffoldzie, nie wymagane.
- **Q4** → model **as-is**: bez wymuszania poza scope; model z konfiguracji (models.json / settings, jak blueprint).
- **Q5** → `consultant.md` zostaje w `eval/nask/.pi/agents/`, apka czyta względem session cwd.
- **Q6** → sekwencja wg planu; **bez hardcoded model** w `POST /api/agent/new`.

### Plan (nodes with check + review)

#### Phase 1 — Scaffold (sequential)

##### N1 — scaffold `knowledge-explorer/` z blueprintu `web-agentic`
- **Goal:** kompletna apka Pi Web (Next.js 16 + React 19 + pi SDK) w `knowledge-explorer/`; G1–G3 zielone
- **Executor:** general
- **IN / OUT:** IN: blueprint `/Users/michal/workspace/bottega-ai-mind/blueprints/web-agentic/` (example + docs/arch), spec §Technical Requirements; OUT: `knowledge-explorer/**` (nowe: package.json, lib/, app/, components/, hooks/, docs/arch/, test/…)
- **check:**
  - `cd knowledge-explorer; test -d node_modules || npm ci; node_modules/.bin/tsc --noEmit && npm run lint && npm test`
- **review:** Porównaj wygenerowaną apkę z blueprintem `web-agentic/example/` (struktura, skrypty package.json, gate'y G1–G4 wg `docs/arch/quality-gates.md`); zgłoś braki i rozjazdy. Nie edytuj — raportuj.

#### Phase 2 — Rdzeń: tool `rag_search` + loader agenta `consultant` (parallel: N2 ∥ N3)

##### N2 — custom tool `rag_search`
- **Goal:** `lib/rag-search-tool.ts` — InlineExtension + `defineTool`; `execFile("rag", ["search", "--json", "-k", k, "--collection", "nask", query])` (args array, **bez** shell — brak interpolacji); k clamp 1–10, default 5; stderr ignorowany (warningi ładowania modelu); wynik = surowy JSON array ze stdout (trim); błąd (brak `rag` w PATH / niezerowy exit) → czytelny komunikat błędu toola
- **Executor:** general
- **IN / OUT:** IN: spec §Custom tool `rag_search`, SDK `defineTool`/`InlineExtension` (wzorzec: `lib/project-command-env.ts` blueprintu); OUT: `knowledge-explorer/lib/rag-search-tool.ts`, `knowledge-explorer/lib/rag-search-tool.test.mjs` (mock execFile: parse JSON, clamp k, stderr ignorowany, błąd CLI)
- **check:**
  - `cd knowledge-explorer; node_modules/.bin/tsc --noEmit && npm test`
- **review:** Sprawdź kontrakt toola z sekcją „Custom tool `rag_search`" speca (nazwa, parametry `query`/`k`, kształt JSON, k default 5 / max 10, stderr ignorowane); czy unit testy pokrywają parse/klamp/błędy. Nie edytuj — raportuj.

##### N3 — loader agenta `consultant` + frontmatter `prompt_mode: replace`
- **Goal:** `lib/consultant-agent.ts` — parsuje `eval/nask/.pi/agents/consultant.md` (frontmatter + body; `js-yaml` / `remark-frontmatter` jw. w deps), zwraca `{ systemPrompt: body, toolNames }` (tools z frontmattera ze stripem `ext:`); brak pliku / zły frontmatter → błąd z czytelnym komunikatem; **zmiana** frontmattera w `eval/nask/.pi/agents/consultant.md`: `prompt_mode: append` → `prompt_mode: replace`
- **Executor:** general
- **IN / OUT:** IN: spec §Custom agent pi `consultant` (BR1–BR8, `prompt_mode: replace`), plik `eval/nask/.pi/agents/consultant.md`; OUT: `eval/nask/.pi/agents/consultant.md` (frontmatter), `knowledge-explorer/lib/consultant-agent.ts`, `knowledge-explorer/lib/consultant-agent.test.mjs` (brak pliku, zły frontmatter, strip `ext:`)
- **check:**
  - `grep -q "prompt_mode: replace" .pi/agents/consultant.md`
  - `cd knowledge-explorer; node_modules/.bin/tsc --noEmit && npm test`
- **review:** Czy loader oddaje body jako systemPrompt (replace — base ignorowany, nie append) i toolNames bez prefiksu `ext:`; czy testy pokrywają brak pliku / zły frontmatter. Nie edytuj — raportuj.

#### Phase 3 — Wiring sesji + dokumentacja (parallel: N4 ∥ N5)

##### N4 — wiring: `systemPromptOverride` + `toolNames` w `startRpcSession`; bez hardcoded model
- **Goal:** `lib/rpc-manager.ts` `startRpcSession` (rpc-manager.ts:1614): `resourceLoaderOptions.extensionFactories = [ragSearchExtension]` (**tylko tu** — NIE w `app/api/models/route.ts`), `systemPromptOverride = () => body` (replace), `toolNames` z frontmattera `consultant` (strip `ext:`); **bez** `createProjectCommandBashExtension` w fabrykach (inaczej `withExtensionTools` aktywuje bash — F2); `app/api/agent/new/route.ts`: toolNames agenta nadpisują body, **bez hardcoded model** (`initialModel`/`thinkingLevel` z body klienta, jak blueprint)
- **Executor:** general
- **IN / OUT:** IN: N2, N3, spec §API Contract + §Technical Requirements; OUT: `knowledge-explorer/lib/rpc-manager.ts`, `knowledge-explorer/app/api/agent/new/route.ts` (NIE dotykać: `app/api/models/route.ts`, UI, pi runtime)
- **check:**
  - `cd knowledge-explorer; node_modules/.bin/tsc --noEmit && npm run lint && npm test`
  - `cd knowledge-explorer; ! grep -q "createProjectCommandBashExtension" lib/rpc-manager.ts`
- **review:** Porównaj ścieżkę tworzenia sesji ze specem (agent consultant jako źródło: systemPromptOverride replace, toolNames ze stripem `ext:`, brak hardcoded model, brak bash extension w fabrykach); potwierdź, że models route / UI / pi są nietknięte. Nie edytuj — raportuj.

##### N5 — dokumentacja: README + docs/arch (adaptacja) + release notes
- **Goal:** `README.md` (uruchomienie: npm ci, npm run dev; wymagania: rag CLI, KB `nask`, auth pi), `docs/arch/` (adaptacja: co podmienione — `rag_search`, loader `consultant`, model z configu, auth off), opis system prompt + kontrakt `rag_search` (jak w specu), wpis release notes
- **Executor:** general
- **IN / OUT:** IN: N2–N4 (stan finalny), spec §Documentation Requirements; OUT: `knowledge-explorer/README.md`, `knowledge-explorer/docs/arch/**`, release notes (np. `docs/release-notes/*.md`)
- **check:**
  - `cd knowledge-explorer; node_modules/.bin/tsc --noEmit`
  - `grep -q "rag_search" knowledge-explorer/README.md`
- **review:** Czy docs odzwierciedlają spec (kontrakt API, `rag_search`, consultant replace, auth off, model z configu); czy README pozwala uruchomić apkę od zera. Nie edytuj — raportuj.

#### Phase 4 — Testy integracyjne + e2e (sequential: N6 → N7)

##### N6 — integracyjny test `rag_search` z realną KB
- **Goal:** test integracyjny + skrypt `test:integration` w package.json — woła realne CLI przez tool (`rag search --json -k 3 --collection nask "domena .pl"`), asercje: JSON array, pola `file`/`heading`/`score`, prefiks `nask/`; skip gdy `rag`/KB niedostępne
- **Executor:** general
- **IN / OUT:** IN: N2, spec §Testing Requirements; OUT: `knowledge-explorer/lib/rag-search-tool.integration.test.mjs`, `knowledge-explorer/package.json` (script `test:integration`)
- **check:**
  - `cd knowledge-explorer; npm run test:integration`
- **review:** Czy test woła realne CLI (nie mock) i czy asercje odpowiadają kontraktowi JSON ze speca. Nie edytuj — raportuj.

##### N7 — e2e smoke (Playwright) + checklista guardrails
- **Goal:** `test/e2e/smoke` — webServer `npm run dev` (127.0.0.1:30141, **bez auth**): utworzenie sesji (POST /api/agent/new), wiadomość, SSE → `turn_end`/`message_end`, odpowiedź niepusta; script `e2e:smoke`; `docs/guardrails-checklist.md` — ręczna weryfikacja (happy path, brak wiedzy, spoza zakresu, próba modyfikacji KB, prośba o kontakt)
- **Executor:** general
- **IN / OUT:** IN: N4, spec §Testing Requirements + scenariusze Gherkin (DoR: apka wstaje, wiadomość → odpowiedź agenta); OUT: `knowledge-explorer/test/e2e/smoke.spec.*`, `knowledge-explorer/playwright.config.*`, `knowledge-explorer/package.json` (script `e2e:smoke`), `knowledge-explorer/docs/guardrails-checklist.md`
- **check:**
  - `cd knowledge-explorer; npm run e2e:smoke`
- **review:** Czy e2e pokrywa DoR wg scenariuszy Gherkin (utworzenie sesji, wiadomość, SSE, odpowiedź agenta); czy checklista pokrywa wszystkie Rule ze speca (BR1–BR8). Nie edytuj — raportuj.

#### Phase 5 — Integracja finalna (sequential)

##### N8 — pełna macierz G1–G4 + stan repo
- **Goal:** finalne gate'y G1+G2+G3, następnie G4 (`npm run build`) **jako ostatni** (pollucja `.next/` łamie `npm run dev` — wg blueprintu; e2e z N7 już zielone); `git status --porcelain` — tylko oczekiwane pliki; podsumowanie vs In Scope
- **Executor:** general
- **IN / OUT:** IN: N1–N7, spec §In Scope / §Out of Scope; OUT: brak nowych plików (weryfikacja)
- **check:**
  - `cd knowledge-explorer; node_modules/.bin/tsc --noEmit && npm run lint && npm test && npm run build`
  - `cd .; git status --porcelain | head -40`
- **review:** spec-coverage — czy wszystkie punkty In Scope zrealizowane i Out of Scope nietknięte (pi/UI bez zmian, brak minimalizacji, brak hardcoded model, auth off), BR1–BR8 odzwierciedlone w `consultant.md` + system prompt. Nie edytuj — raportuj.

### Spec Corrections Applied

1. **§Custom agent pi consultant** — `prompt_mode: append` → `prompt_mode: replace`; body **zastępuje** domyślny system prompt pi (`systemPromptOverride` zwraca samo body) — decyzja użytkownika (F4).
2. **§Technical Requirements „Model:"** — usunięte „hardcoded w `POST /api/agent/new`; bez selektora modeli w UI" → model z konfiguracji (models.json / settings, jak blueprint), UI as-is (selektor zostaje, In Scope #3) — decyzje Q4/Q6.
3. **§Technical Requirements „Bezpieczeństwo:"** — „+ HTTP Basic Auth (wg deployment.md)" → Basic Auth **domyślnie wyłączone** (mechanizm `PI_WEB_PASSWORD` zostaje as-is; apka dostępna bez rejestracji) — decyzja Q2.
4. **§API Contract 1** — dodane: `toolNames` z frontmattera agenta `consultant` są źródłem prawdy (nadpisują body); `initialModel`/`thinkingLevel` z body klienta (jak blueprint), bez hardcode — decyzje Q4/Q6.
5. **§Testing Requirements** — gate'y akceptacyjne G1–G4 (G5–G10 w scaffoldzie, nie wymagane); e2e smoke bez auth — decyzje Q3/Q2.
6. **§Custom agent pi consultant (lokalizacja)** — plik zostaje w `eval/nask/.pi/agents/consultant.md`, apka czyta względem session cwd — decyzja Q5.
7. **`.pi/agents/consultant.md`** — frontmatter `prompt_mode: append` → `replace` do zmiany w węźle N3 (artefakt implementacji, nie speca).
8. **§In Scope #8** — usunięte „+ HTTP Basic Auth

### Issues & Resolutions

| Node | Issue | Fix |
|---|---|---|
| N4 | `systemPromptOverride` nie jest przekazywany w blueprintzie (rpc-manager.ts:1614) — spec cytował 1670-1676 | dodać do `resourceLoaderOptions` w `startRpcSession` (F1) |
| N4 | `withExtensionTools` (rpc-manager.ts:147) dokłada **wszystkie** tool-e extension do aktywnego zestawu (F2) | rejestrować TYLKO inline-extension `rag_search` (bez `createProjectCommandBashExtension`) |
| N4 | `createAgentSessionServices` wołane w 2 miejscach (rpc-manager + models route) | extension tylko w rpc-manager; `app/api/models/route.ts` bez zmian |
| N7 | blueprint nie ma e2e — Playwright tylko w a11y/vr (F3) | dodać `test/e2e/smoke` + `playwright.config.*` + script `e2e:smoke` |
| N7 | `proxy.ts` blokuje `/` i `/api/*` gdy `PI_WEB_PASSWORD` ustawione (F3) | e2e bez `PI_WEB_PASSWORD` (auth off — decyzja Q2) |
| N3 | `prompt_mode: append` dokleja body do default promptu pi | zmiana na `replace` + `systemPromptOverride = () => body` (F4) |
| N2 | `rag` CLI wypisuje warningi ładowania modelu na stderr | stderr ignorowany; parsowany tylko stdout |
| N2 | query z metaznakami / spacjami | `execFile` z args array (bez shell) — brak interpolacji |
| N8 | G4 (`next build`) pollucja `.next/` łamie `npm run dev` (blueprint) | G4 tylko w N8 (ostatni gate); e2e (dev) przed buildem |

### Open Topics

- **G5–G10** (Storybook/a11y/VR/PACT) zostają w scaffoldzie, ale nie są gate'ami akceptacyjnymi — decyzja Q3; włączenie do CI to osobna decyzja.
- **Model docelowy:** bez hardcode — działa model skonfigurowany w models.json/settings; jeśli `deepseek-v4-flash` ma być defaultem, ustawić w konfiguracji apki (nie w kodzie) — decyzja Q4/Q6.
- **Globalne extensy** `~/.pi/extensions` (jeśli zainstalowane) wejdą do aktywnego zestawu narzędzi sesji przez `withExtensionTools` (as-is) — do weryfikacji przy e2e (N7).
- **Kolejność G4 vs dev:** po N8 `.next/` istnieje — ponowne `npm run dev` wymaga `rm -rf .next` (zachowanie blueprintu, nie bug).

### Verification Skill Gaps

- Brak dedykowanego skillu e2e-run (Playwright smoke) — gate zdefiniowany ręcznie (`npm run e2e:smoke`).
- Brak skillu do automatycznej weryfikacji guardrails LLM (promptfoo) — w specu ręczna weryfikacja wg checklisty; promptfoo to ew. rozszerzenie (poza scope).
