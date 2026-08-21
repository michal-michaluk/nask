# Knowledge Explorer — czat z bazą wiedzy NASK

Czat webowy (Next.js 16 + React 19 + pi SDK), w którym klient NASK rozmawia **po polsku**
z asystentem opartym o istniejącą bazę wiedzy `nask` (produkty i oferty, firma, punkty obsługi
klienta, kontakty, domeny .pl, cyberbezpieczeństwo, usługi dla administracji, edukacja itd.).

Odpowiedzi pochodzą **wyłącznie z bazy wiedzy** i cytują źródła (plik + nagłówek z KB). Czat
nie modyfikuje dokumentacji — sesja działa jako custom agent pi `consultant` z ograniczonymi
narzędziami: `rag_search` (semantyczne wyszukiwanie w KB) + `read` (odczyt pełnych plików KB).

Adaptacja blueprintu `web-agentic` (Pi Web): UI, runtime pi i modele pozostają jak w bazie;
różnice opisuje `docs/arch/knowledge-explorer.md`.

## Wymagania

| Wymaganie | Opis |
|-----------|------|
| Node.js | ≥ 22.19 (`node --version`) |
| `rag` CLI w PATH | lokalny, read-only (obecnie `~/.local/bin/rag`) |
| KB `nask` zaindeksowana | `~/.agents/knowledge/nask/` — ChromaDB + model `intfloat/multilingual-e5-small` |
| Auth pi | `~/.pi/agent/auth.json` — kredencjały providera `deepseek` (model z konfiguracji apki) |

Weryfikacja środowiska:

```bash
rag search --json -k 2 --collection nask "domena .pl"   # powinno zwrócić JSON array z wynikami
```

## Uruchomienie

```bash
npm ci
npm run dev
```

Dev server: **http://127.0.0.1:30141** (nasłuch tylko na `127.0.0.1`).

> Nie uruchamiaj `npm run build` / `next build` podczas normalnego rozwoju — zapis do `.next/`
> przeszkadza dev serverowi (build to praca release'owa).

Wspólne checki:

```bash
npm test
node_modules/.bin/tsc --noEmit
npm run lint
```

## Jak to działa

1. **Sesja czatu** — `POST /api/agent/new` tworzy sesję pi (`startRpcSession` w
   `lib/rpc-manager.ts`); `cwd` = root repo (`eval/nask`), model/thinking z body klienta
   (bez hardcode — default z `models.json` / settings).
2. **Agent `consultant`** — sesja ładuje custom agenta pi z `.pi/agents/consultant.md`
   (loader `lib/consultant-agent.ts`): **body** pliku staje się system promptem sesji
   (`systemPromptOverride`, `prompt_mode: replace` — domyślny prompt pi jest ignorowany),
   a **`tools:`** z frontmattera (`ext:rag_search, read`) staje się listą aktywnych narzędzi
   (prefiks `ext:` jest zdejmowany).
3. **Narzędzia** — `rag_search` (custom tool, inline extension rejestrowana tylko przy
   starcie sesji) + `read` (wbudowane). Agent nie ma narzędzi zapisu ani wykonywania poleceń.
4. **Odpowiedzi** — streaming przez SSE (`GET /api/agent/[id]/events`); odpowiedzi oparte na
   KB cytują źródła (plik + nagłówek).

Kontrakt narzędzia `rag_search` i pełny opis system promptu (reguły BR1–BR8) znajdziesz w
[docs/arch/knowledge-explorer.md](docs/arch/knowledge-explorer.md).

### Narzędzie `rag_search` — skrót

```
rag_search(query: string, k?: number)      // k: default 5, max 10 (clamp 1–10)
```

Wywołuje lokalne CLI bez shell (args array):

```
rag search --json -k <k> --collection nask "<query>"
```

Zwraca surowy JSON array ze stdout (`file`, `line_start`, `line_end`, `heading`, `collection`,
`score`, `snippet`); stderr jest ignorowany (tam trafiają warningi ładowania modelu).

## Model i uwierzytelnianie

- **Model:** z konfiguracji apki (`models.json` / settings, jak w blueprintzie) — nic nie jest
  hardkodowane w kodzie; selektor modeli w UI działa as-is.
- **Auth:** Basic Auth jest **domyślnie wyłączone** — apka działa bez rejestracji. Mechanizm
  `PI_WEB_PASSWORD` (proxy.ts) zostaje as-is; włączenie wymusza HTTP Basic Auth (użytkownik
  `pi`):

  ```bash
  PI_WEB_PASSWORD='długie-losowe-hasło' npm run dev
  ```

## Struktura repozytorium

```text
app/                  Next.js UI i API routes
components/           Komponenty React
hooks/                Stan klienta i interakcje
lib/                  Logika sesji, agenta, modeli, plików i bezpieczeństwa
  rag-search-tool.ts      Custom tool `rag_search` + inline extension
  consultant-agent.ts     Loader agenta `consultant` (.pi/agents/consultant.md)
  rpc-manager.ts          startRpcSession: extension, systemPromptOverride, toolNames
public/               Statyczne assety
docs/                 Dokumentacja (arch, release notes, spec)
```

Agent `consultant` (system prompt + narzędzia) żyje w repo nadrzędnym:
`../.pi/agents/consultant.md` (wersjonowany, czytany względem `cwd` sesji).

## Jakość

- Gate'y akceptacyjne: **G1** `tsc --noEmit` · **G2** `npm run lint` · **G3** `npm test` ·
  **G4** `npm run build` (wg `docs/arch/quality-gates.md`).
- G5–G10 (Storybook/a11y/VR/PACT) pozostają w scaffoldzie as-is — nie są gate'ami tego zakresu.

## Uwagi

- **Dane agenta:** apka czyta dane pi z `~/.pi/agent` (pliki sesji `sessions/<encoded-cwd>/…`),
  tak jak pi — można przeglądać i wznawiać istniejące sesje.
- **Dostęp do plików:** przeglądarka plików ograniczona do katalogów roboczych wybranych w apce
  (nie jest przeglądarką całego systemu plików).
- **Pierwsze `rag_search` po restarcie** może trwać dłużej (ładowanie modelu embeddingów);
  docelowo retrieval < 1–2 s.

## Licencja

[MIT](./LICENSE) — bazuje na [Pi Web](https://github.com/agegr/pi-web) (MIT).
