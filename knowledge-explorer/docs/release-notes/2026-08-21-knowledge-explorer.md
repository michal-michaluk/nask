# Release notes — Knowledge Explorer

## 2026-08-21 — Knowledge Explorer: czat z bazą wiedzy NASK

Nowa aplikacja w tym workspace: **Knowledge Explorer** (`knowledge-explorer/`) — polskojęzyczny
czat kliencki z dostępem do istniejącej bazy wiedzy `nask` (KB w `~/.agents/knowledge/nask/`,
retrieval przez lokalne CLI `rag search`).

### Nowości

- **Custom tool `rag_search`** — semantyczne wyszukiwanie w KB `nask` przez lokalne CLI
  (`rag search --json -k <k> --collection nask "<query>"`); parametry `query` / `k` (default 5,
  max 10); wynik = JSON array z `file`/`line_start`/`line_end`/`heading`/`collection`/`score`/
  `snippet`; stderr CLI ignorowany (warningi ładowania modelu); rejestrowany tylko przy starcie
  sesji czatu (`lib/rag-search-tool.ts`).
- **Custom agent pi `consultant`** — `.pi/agents/consultant.md` (frontmatter `prompt_mode: replace`,
  `tools: ext:rag_search, read`): body pliku zastępuje domyślny system prompt pi
  (`systemPromptOverride`), narzędzia z frontmattera (strip `ext:`) stają się aktywnym zestawem
  sesji; reguły BR1–BR8 (jedno źródło wiedzy, cytowanie, brak modyfikacji KB, guardrails,
  kontakt bez nachalności, brak wiedzy → przyznanie + kierowanie do kontaktu)
  (`lib/consultant-agent.ts`).
- **Wiring sesji** — `startRpcSession` używa agenta `consultant` jako źródła konfiguracji;
  `toolNames` z frontmattera nadpisują body requestu; model bez hardcode (z konfiguracji
  `models.json` / settings); Basic Auth domyślnie wyłączone (mechanizm `PI_WEB_PASSWORD`
  zostaje, opcjonalny).
- **Dokumentacja** — README (uruchomienie, wymagania: `rag` CLI, KB `nask`, auth pi), delta arch
  (`docs/arch/knowledge-explorer.md`: co podmienione, kontrakt `rag_search`, system prompt BR1–BR8),
  wpis w `docs/arch/index.md`.
- **Testy** — unit dla `rag_search` (mock CLI: parse JSON, clamp `k`, stderr, błędy) i loadera
  `consultant` (brak pliku, zły frontmatter, strip `ext:`); integracyjny test z realną KB;
  e2e smoke (Playwright) — sesja → wiadomość → odpowiedź agenta.

### Zakres

- UI, runtime pi i konfiguracja modeli bez zmian (blueprint `web-agentic` as-is);
  gate'y akceptacyjne G1–G4 (G5–G10 w scaffoldzie, nieakceptacyjne).
- Poza zakresem (deferred #5/#4/#3): minimalizacja narzędzi, chipsy cytatów, microsandbox,
  dedykowany środowiskowy system prompt.
