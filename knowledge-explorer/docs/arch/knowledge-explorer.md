# Knowledge Explorer — delta vs blueprint `web-agentic`

> Dokumentacja **różnicowa (delta)** względem blueprintu `web-agentic`. Pozostałe pliki
> `docs/arch/*.md` opisują bazę (Pi Web) as-is; ten dokument opisuje, co Knowledge Explorer
> podmienia i co zostaje bez zmian. Źródło prawdy: `docs/spec/knowledge-explorer.md`.

## Kontekst

Knowledge Explorer to czat webowy, w którym klient NASK rozmawia po polsku z asystentem
opartym o istniejącą bazę wiedzy `nask` (KB: `~/.agents/knowledge/nask/`, ChromaDB + model
`intfloat/multilingual-e5-small`, dostęp przez lokalne CLI `rag search`). Aplikacja to scaffold
blueprintu `web-agentic` (Next.js 16 + React 19 + pi SDK 0.84.2); zmiany ograniczają się do
warstwy sesji/agenta — UI, runtime pi i modele pozostają jak w blueprintzie.

## Co podmienione (delta)

### 1. Custom tool `rag_search` — `lib/rag-search-tool.ts` (N2)

Blueprintowa rejestracja narzędzi zostaje rozszerzona o **jeden** inline extension rejestrujący
custom tool:

| Element | Wartość |
|---------|---------|
| Extension | `pi-web-rag-search` (`InlineExtension`, `hidden: true`) |
| Tool | `rag_search` (przez `defineTool` z `@earendil-works/pi-coding-agent`) |
| Parametry | `query: string`, `k?: number` (default 5, max 10 — clamp 1–10) |
| Wywołanie | `child_process.execFile("rag", [...args])` — args array, **bez shell** (brak interpolacji query) |
| Timeout / buffer | 60 s / 16 MB |
| Rejestracja | **tylko** w `startRpcSession` (`resourceLoaderOptions.extensionFactories`) — **nie** w `app/api/models/route.ts` |
| Błąd | czytelny komunikat toola (ENOENT → „rag CLI unavailable…", niezerowy exit → kod błędu, zły JSON → komunikat parse) |

**Świadome odstępstwo od blueprintu:** `createProjectCommandBashExtension` **nie jest**
rejestrowany w fabrykach sesji czatu — inaczej `withExtensionTools` (rpc-manager.ts:147)
dokładałby `bash` do aktywnego zestawu narzędzi (F2). Pełny toolset blueprintu pozostaje
dostępny w apce (as-is); ograniczenie dotyczy tylko sesji czatu przez agenta `consultant`.

Kontrakt narzędzia (parametry, wynik JSON, zachowanie) — patrz sekcja poniżej.

### 2. Loader agenta `consultant` — `lib/consultant-agent.ts` (N3)

Blueprint nie zna custom agentów pi; Knowledge Explorer dodaje loader, który czyta
`.pi/agents/consultant.md` z roota repo (`eval/nask/`, dwa poziomy wyżej od `lib/`):

| Element | Wartość |
|---------|---------|
| Wejście | `eval/nask/.pi/agents/consultant.md` (wersjonowany; frontmatter YAML + body Markdown) |
| Wyjście | `{ systemPrompt: string, toolNames: string[] }` |
| `systemPrompt` | **body** pliku (po frontmatterze, trim) |
| `toolNames` | `tools:` z frontmattera (`ext:rag_search, read`) ze **stripem prefiksu `ext:`** → `["rag_search", "read"]` |
| Błąd | brak pliku / brak lub zły frontmatter → czytelny komunikat (nie cichy fallback) |

Frontmatter agenta (`prompt_mode: replace`, `tools: ext:rag_search, read`) jest **źródłem
prawdy** dla konfiguracji sesji czatu.

### 3. Wiring sesji — `lib/rpc-manager.ts` `startRpcSession` + `app/api/agent/new/route.ts` (N4)

| Element | Zmiana względem blueprintu |
|---------|----------------------------|
| `extensionFactories` | `[ragSearchExtension]` — tylko inline extension `rag_search` (bez bash extension) |
| `systemPromptOverride` | `() => body` agenta `consultant` — `prompt_mode: replace`: body **zastępuje** domyślny system prompt pi (base ignorowany, nie append) |
| `toolNames` | z frontmattera `consultant` (strip `ext:`) — **nadpisują** `toolNames` z body requestu |
| Model | **bez hardcode**: `initialModel`/`thinkingLevel` z body klienta przechodzą jak w blueprintzie; default z `models.json` / settings |

Sesja czatu aktywuje wyłącznie `rag_search` + `read` (bez `bash`/`edit`/`write`). Ograniczenie
wynika z agenta `consultant`, nie ze zmiany pi (konstrukcyjne wymuszenie → deferred #5/#3).

### 4. Auth — domyślnie wyłączone

Blueprintowe HTTP Basic Auth jest **domyślnie wyłączone** (apka dostępna bez rejestracji);
mechanizm `PI_WEB_PASSWORD` (proxy.ts, wg `docs/arch/deployment.md`) zostaje as-is i może być
włączony opcjonalnie (użytkownik `pi`). E2E smoke działa bez auth.

## Kontrakt narzędzia `rag_search`

### Parametry

| Parametr | Typ | Opis |
|----------|-----|------|
| `query` | `string` | zapytanie wyszukiwania (polskie lub angielskie) |
| `k` | `number?` | liczba wyników — default 5, max 10 (clamp do zakresu 1–10) |

### Wywołanie CLI (bez shell)

```text
rag search --json -k <k> --collection nask "<query>"
```

### Wynik (JSON array ze stdout, trim)

| Pole | Typ | Opis |
|------|-----|------|
| `file` | `string` | ścieżka pliku w KB (prefiks `nask/`) |
| `line_start` / `line_end` | `number` | zakres wierszy chunku w pliku |
| `heading` | `string` | nagłówek sekcji |
| `collection` | `string` | `"nask"` |
| `score` | `number` | podobieństwo semantyczne |
| `snippet` | `string` | treść chunku (używana jako kontekst) |

Przykład:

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

Agent używa `snippet`/`heading` jako kontekstu i **cytuje** `file` + `heading` (BR4); gdy snippet
nie wystarcza, czyta pełny plik narzędziem `read`.

### Zachowanie i błędy

| Sytuacja | Zachowanie |
|----------|------------|
| stderr CLI | **ignorowany** (warningi ładowania modelu embeddingów) |
| brak `rag` w PATH (ENOENT) | błąd toola: „rag CLI unavailable: 'rag' was not found in PATH…" |
| niezerowy exit code | błąd toola: „command exited with code N" |
| niepoprawny / nie-array JSON | błąd toola: „invalid JSON output from rag CLI…" / „non-array JSON value" |
| abort (AbortSignal) | błąd toola: „rag search aborted" |
| timeout (60 s) | proces ubijany przez SIGTERM; błąd toola z generycznym komunikatem (bez kodu wyjścia) |

## System prompt agenta `consultant` (BR1–BR8)

Plik `eval/nask/.pi/agents/consultant.md` — frontmatter:

```yaml
name: consultant
description: Asystent obsługi klienta NASK — odpowiada na podstawie bazy wiedzy nask…
tools: ext:rag_search, read
prompt_mode: replace
```

Body = instrukcje BR1–BR8 (numeracja reguł w pliku różni się od numeracji BR w specu —
mapowanie poniżej):

| BR (spec) | Reguła w `consultant.md` | Treść |
|-----------|--------------------------|-------|
| BR1 | 1 | jedno źródło wiedzy — tylko KB `nask` przez `rag_search`, bez zmyślania |
| BR2 | 2 | pełny zakres tematyczny KB (produkty, oferty, firma, punkty obsługi, kontakty, domeny .pl, cyberbezpieczeństwo, administracja, edukacja, infrastruktura, B+R) |
| BR4 | 3 | cytowanie źródeł (plik + nagłówek z wyników `rag_search`) |
| BR7 | 4 | zwięźle i po polsku |
| BR5 | 5 | kontakt bez nachalności — tylko gdy klient zapyta |
| BR8 | 6 | brak wiedzy — przyznanie wprost + wskazanie kanałów kontaktu |
| BR3 | 7 | nie modyfikuj dokumentacji — tylko narzędzia odczytu (`rag_search`, `read`) |
| BR6 | 8 | guardrails — tematy spoza zakresu (polityka, filozofia, inne firmy) → grzeczna odmowa |

Semantyka: `prompt_mode: replace` + `systemPromptOverride = () => body` → body **zastępuje**
domyślny system prompt pi. `tools: ext:rag_search, read` → aktywne narzędzia sesji
`["rag_search", "read"]`.

## Co zostaje as-is (bez zmian)

| Element | Status |
|---------|--------|
| UI (AppShell, ChatWindow/MessageView/ChatInput, FileViewer, TabBar, worktree switcher, selektor modeli) | bez zmian |
| Runtime pi / `SYSTEM.md` | bez zmian |
| `app/api/models/route.ts` + konfiguracja modeli (`models.json`, auth providerów) | bez zmian |
| Sesje (dev): `~/.pi/agent/sessions/*.jsonl` | bez zmian |
| Gate'y G5–G10 (Storybook/a11y/VR/PACT) | w scaffoldzie as-is, nieakceptacyjne |
| `PI_WEB_PASSWORD` (Basic Auth, proxy.ts) | as-is, domyślnie wyłączone |
| Pełny toolset blueprintu (poza sesjami czatu) | as-is |

## Pliki dotknięte deltą

| Plik | Rola |
|------|------|
| `lib/rag-search-tool.ts` | tool `rag_search` + inline extension `pi-web-rag-search` |
| `lib/rag-search-tool.test.mjs` | unit: parse JSON, clamp `k`, stderr ignorowany, błędy CLI |
| `lib/consultant-agent.ts` | loader agenta `consultant` (body → systemPrompt, tools → toolNames) |
| `lib/consultant-agent.test.mjs` | unit: brak pliku, zły frontmatter, strip `ext:` |
| `lib/rpc-manager.ts` | `startRpcSession`: extension factories, `systemPromptOverride`, toolNames |
| `app/api/agent/new/route.ts` | przepuszcza body klienta (bez hardcode modelu) |
| `../.pi/agents/consultant.md` | system prompt (BR1–BR8) + `tools:` + `prompt_mode: replace` |

## Deferred (poza tym zakresem)

Minimalizacja narzędzi (#5), rozszerzenia funkcjonalne / chipsy cytatów (#4), microsandbox +
dedykowany środowiskowy system prompt (#3), modyfikacja `SYSTEM.md`, publiczny hosting.
