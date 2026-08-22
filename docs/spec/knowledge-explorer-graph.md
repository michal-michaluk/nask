# Knowledge Explorer — rozszerzenie: wizualny graf wiedzy 3D

> Feature spec (business-feature). Status: **DoR-ready** — publikacja na polecenie użytkownika.
> Backlog parent: https://github.com/michal-michaluk/nask/issues/1
> Spec ticket: https://github.com/michal-michaluk/nask/issues/4

## TL;DR

Dodanie wizualnego grafu wiedzy 3D do istniejącej apki `knowledge-explorer/` (Next.js 16 +
React 19 + pi SDK). Graf bazuje na blueprintcie `web-knowledge-graph` (three.js · @react-three/fiber 9 ·
postprocessing · zustand). Bez labeli 3D (troika-three-text) — czcionka Noto_Sans_Mono
w HUDzie HTML. Jest osadzony **nad czatem**
na tej samej stronie: użytkownik może czatować LUB explorować graf. Obie części załadowane
jednocześnie, brak interakcji między nimi (każda ma własny stan).

Dane grafu: 103+ węzłów z glossarza NASK, ~2000 krawędzi (co-occurrence paragraph-level),
sekcje wg 11 dziedzin glossarza. Generowane przez `scripts/build-graph-glossary.mjs`
(adapter `glossary-to-graph.md`) — raz na build, potem baked JSON.

## Gap Analysis

### Current State

| Aspekt | Stan |
|--------|------|
| Aplikacja | `knowledge-explorer/` — Next.js 16 + React 19 + pi SDK, App Router |
| Chat | Działa: `Consultant` agent, `rag_search` + `read` tool, SSE streaming |
| UI | AppShell: sidebar, chat window, file viewer, top bar |
| Graf | **Brak** — apka nie ma żadnego komponentu 3D / grafu |
| Zależności 3D | Brak: `three`, `@react-three/fiber`, `camera-controls`, `troika-three-text` itd. |
| Dane grafu | Brak — glossarz NASK istnieje (`glossar.md` + 337 plików KB), ale nie w formacie `graph.json` |
| Blueprint | `web-knowledge-graph` istnieje w `blueprints/` z pełnym przykładem i adapterem glossary-to-graph |

### Gaps Identified

1. **Komponent grafu 3D** — brak w apce. Trzeba przenieść `src/atlas/` z blueprintu do
   `knowledge-explorer/`. R3F Canvas wymaga `'use client'` + dynamic import `ssr: false`.
2. **Dane grafu** — brak `graph.json` dla NASK KB. Trzeba uruchomić `build-graph-glossary.mjs`
   na `glossar.md` + corpus KB. Wynik: `src/atlas/data/graph.json`.
3. **Zależności** — brak paczek R3F/three.js w `package.json`. Dodać: `three`,
   `@react-three/fiber`, `@react-three/postprocessing`, `camera-controls`, `postprocessing`,
   `troika-three-text`, `zustand`, `dompurify`, `marked`, `d3-force-3d`.
4. **Layout strony** — `app/page.tsx` renderuje tylko `<AppShell />`. Trzeba zmienić na
   split: graf (górna część) + czat (dolna część). Brak interakcji między nimi.
5. **Script budowania grafu** — potrzeba `scripts/build-graph.mjs` (lub uruchomienie
   istniejącego z blueprintu). Na razie generacja ręczna / npm script. W przyszłości:
   automatyczna przy rebuildzie.

### Task Characteristics

- `creates_new_entities`: **tak** — nowy komponent grafu 3D, nowy katalog `atlas/`, dane grafu
- `modifies_existing_code`: **tak** — `app/page.tsx`, `package.json` (deps + script)
- `ui_heavy`: **tak** — zmiana layoutu strony, nowy komponent 3D
- `involves_data_operations`: **nie** — dane to baked JSON artifact, nie live CRUD

### User Journey Impact

| Wymiar | Przed | Po | Ocena |
|--------|-------|----|-------|
| Reachability | Czat na starcie | Graf nad czatem — oba widoczne od razu | ✅ |
| Discoverability | — | Graf wizualny, wyszukiwarka, click-to-focus | ✅ nowość |
| Flow Integration | Tylko czat | Czat LUB graf — niezależne | ✅ (brak konfliktu) |

## Tickets

- Backlog parent: https://github.com/michal-michaluk/nask/issues/1
- Spec ticket: https://github.com/michal-michaluk/nask/issues/4
- Deferred — lead on: https://github.com/michal-michaluk/nask/issues/15

## Business Context

### Intro

Osobna apka webowa — czat + graf wiedzy. Klient NASK może:
- rozmawiać po polsku z asystentem (jak dotąd), lub
- explorować wizualny 3D graf terminów NASK: węzły = termy, krawędzie = powiązania
  (co-occurrence w paragraph-level z KB), sekcje = dziedziny glossarza.

Graf oparty na tym samym zbiorze wiedzy co czat (KB `nask`), ale prezentuje go wizualnie
— użytkownik widzi strukturę dziedzin, klika węzły, ogląda term sheet, filtruje sekcje.

**Brak interakcji między grafem a czatem** — to celowy design decision (user story):
- Czat ma stan sesji (agent, kontekst rozmowy)
- Graf ma stan interakcji (focused node, search, section filter)
- Żadna część nie wpływa na drugą
- Oba załadowane na starcie (górna połowa = graf, dolna = czat)

### Materiały wejściowe

- Blueprint `web-knowledge-graph`: `/Users/michal/workspace/bottega-ai-mind/blueprints/web-knowledge-graph/`
  (docs/ + example/ — pełna implementacja)
- Docs: `docs/architecture.md`, `docs/data-model.md`, `docs/atlas-scene.md`,
  `docs/interactions.md`, `docs/glossary-to-graph.md` — adapter glossary → graph dla NASK KB
- KB `nask`: `~/.agents/knowledge/nask/` (337 plików MD, 68 katalogów)
- Glossarz: `~/.agents/knowledge/nask/glossar.md` (11 sekcji, 103+ termy)
- Istniejący spec: `docs/spec/knowledge-explorer.md`
- Istniejąca apka: `knowledge-explorer/`

### Business Rules

- **G1 — jedno źródło prawdy:** graf bazuje na glossarzu NASK i co-occurrence z KB.
  Generowany przez script → baked JSON; nie live-query.
- **G2 — pełny zakres:** graf pokazuje wszystkie termy ze wszystkich 11 sekcji glossarza.
- **G3 — brak interakcji z czatem:** graf i czat mają niezależny stan; kliknięcie w graf
  nie wpływa na czat i odwrotnie.
- **G4 — read-only:** graf jest tylko do eksploracji — nie edytuje węzłów/krawędzi.
- **G5 — dostępność na starcie:** graf widoczny od razu po załadowaniu strony (nad czatem;
  user przewija w dół do czatu).
- **G6 — responsywność:** na desktopie graf zajmuje ~40-50% viewport height,
  na mobile'u ~30-35% (albo alternatywny layout — trzeba zdecydować).
- **G7 — wydajność:** graf 3D z ~103 węzłami i ~2000 krawędzi = trywialny dla R3F
  (blueprint działa z 69 / 527). Brak percepowalnego spowolnienia ładowania strony.

### Success Metric

- **Graf wyświetla się prawidłowo** — canvas R3F renderuje graf z wszystkimi węzłami,
  krawędziami i sekcjami. Weryfikacja: test wizualny / smoke test.

## Scope

### In Scope

1. **Atlas** — komponent 3D grafu wiedzy, port z blueprintu `web-knowledge-graph`:
   - `components/atlas/` — cała scena R3F (Atlas.tsx, CameraRig, Nodes, Edges, Labels,
     Particles, HoverRing, PostFX, MotionTicker, shaders, geometry, motion system, stores)
   - `components/atlas/data/graph.json` — baked dane NASK
   - `components/hud/` — SearchBar, SectionChips, TermSheet (HUD wokół grafu)
   - `components/atlas/data.ts`, `color.ts`, `easings.ts` — theme + helpers
   - **Bez `DebugProbe.tsx`** — dev-only, nie w produkcji
2. **Dane grafu** — wygenerowanie `graph.json` z NASK KB:
   - Uruchomienie `scripts/build-graph-glossary.mjs --glossary ~/.agents/knowledge/nask/glossar.md --corpus ~/.agents/knowledge/nask/ --out components/atlas/data/graph.json --min-weight 2`
   - Wynik: baked JSON z węzłami (slug, title, description, section, links, layout)
3. **Zależności** — dodanie do `package.json`:
   - `three`, `@react-three/fiber`, `@react-three/postprocessing`, `camera-controls`,
     `postprocessing`, `zustand`, `dompurify`, `marked`
   - `devDependencies`: `d3-force-3d`, `@types/three`
4. **Layout strony** — zmiana `app/page.tsx`:
   - `KnowledgeGraphPanel` (use client, dynamic import ssr: false) na górze
   - `AppShell` (istniejący czat) na dole
   - Scroll: cała strona scrolluje — graf fixed-height, czat pod spodem
   - Brak współdzielonego stanu między grafem a czatem
5. **Script npm** — `graph:build` (lub `graph:glossary`) uruchamiający generację danych
6. **Czcionka** — Noto_Sans_Mono (już jest w apce) dla labeli w HUDzie (TermSheet, SearchBar).
   Bez troika-three-text — brak labeli 3D w scenie.

### Out of Scope

- **Interakcja graf ↔ czat** — żadna. Osobne store'y, osobne komponenty.
- **Live update grafu** — generacja raz na build; zmiana KB wymaga rerunu scripta.
- **Lead on (mail, kontakt z człowiekiem, dzwonienie)** — deferred:
  https://github.com/michal-michaluk/nask/issues/15
- **Accessibility (a11y) dla grafu 3D** — canvas R3F jest dekoracyjny; podstawowa
  funkcjonalność (czat) pozostaje w pełni dostępna.
- **Modyfikacja czatu / agenta / pi runtime** — czat działa as-is.
- **Tryb ciemny grafu** — na razie light mode (paper theme jak reference).
  W przyszłości: dostosowanie do `pi-theme` z localStorage.
- **Mobilny alternatywny layout** — na razie ten sam split layout, mniejszy graf.
- **Storybook / VR dla grafu** — osobny scope (jeśli potrzebne).
- **E2E dla grafu** — osobny scope (Playwright test istnieje w blueprintzie: `atlas.spec.ts`).

## API / Data Contract

### Graf — baked JSON (GraphData)

```jsonc
{
  "meta": {
    "title": "NASK Knowledge Graph",
    "subtitle": "Baza wiedzy NASK",
    "layout": { "spacing": 1.0 }
  },
  "generatedFrom": "nask/kb",
  "sections": [
    {
      "title": "instytucja-ustroj",
      "index": 0,
      "slugs": ["pib", "jbr", "kbn", "mc", ...],
      "centroid": [12.3, -4.1, 8.2],
      "radius": 96.4
    }
    // ... 10 więcej sekcji
  ],
  "nodes": [
    {
      "slug": "pib",
      "title": "PIB",
      "description": "Państwowy instytut badawczy",
      "aliases": ["państwowy instytut badawczy"],
      "section": 0,
      "inDegree": 12,
      "links": ["jbr", "kbn", "mc", "ustawa-kominowa", ...],
      "layout": [-16.8, 9.9, -4.9],
      "body": "# PIB\nPaństwowy instytut badawczy (PIB)...",
      "usage": ["Jaki status prawny ma NASK?", "Czy NASK to PIB?"],
      "avoid": "\"instytut naukowy\" (to KBN)"
    }
    // ... 100+ więcej węzłów
  ],
  "edges": [
    { "source": "pib", "target": "jbr" },
    { "source": "pib", "target": "kbn", "control": [x, y, z] }
    // ... ~2000 krawędzi
  ]
}
```

### Graf — żadnych endpointów API

Graf jest baked JSON — ładowany statycznie z `components/atlas/data/graph.json`.
Zero fetch runtime. To celowe (blueprint design decision).

## Design & UI/UX

### Layout strony

```
┌─────────────────────────────────────────────┐
│  ┌─ Top Bar (AppShell) ──────────────────┐  │
│  │  [☰] [brand] [graph controls] [⚙]    │  │
│  └───────────────────────────────────────┘  │
│  ┌─ Knowledge Graph Panel ───────────────┐  │
│  │  [Search bar] [Section chips]         │  │
│  │  ┌─────────────────────────────────┐  │  │
│  │  │    3D Atlas (R3F Canvas)        │  │  │
│  │  │    ~40-50% viewport height      │  │  │
│  │  │                                 │  │  │
│  │  └─────────────────────────────────┘  │  │
│  │  [Term sheet (overlay, click node)]   │  │
│  └──────────────────────────────────────┘  │
│  ┌─ Chat (AppShell content) ────────────┐  │
│  │  [Session sidebar] [Chat window]     │  │
│  │  [File viewer]                       │  │
│  └──────────────────────────────────────┘  │
└─────────────────────────────────────────────┘
```

### Interakcje grafu

Wierne odwzorowanie blueprintu (patrz `docs/interactions.md`):
- **Hover** — podświetlenie węzła, przyciemnienie reszty
- **Click** — fly-to focus, otwarcie TermSheet (markdown body z KB)
- **Search** — repack (matched nodes cluster, non-matches scatter), straight edges
- **Section chips** — filter: tylko węzły danej sekcji aktywne
- **Camera** — orbit/dolly, intro sweep, idle drift
- **Edges** — shockwave przy zmianie focusa

### Kolorystyka

Papierowy theme (jak reference): `#f2f2f0` background, near-black ink.
Sekcje mają własne palety (purple, red, green, lavender, teal, yellow, blue).
Docelowo: wsparcie dark mode przez odczyt `pi-theme` z localStorage (out of scope na teraz).

## Technical Requirements

- **Stack:** Next.js 16 + React 19 + TypeScript + pi SDK (existing) + three.js 0.182 +
  @react-three/fiber 9 + zustand 5 (added)
- **SSR:** Graf jest `'use client'` — import dynamiczny z `ssr: false`, bo R3F używa WebGL,
  niedostępnego na serwerze.
- **Lokalizacja:** `knowledge-explorer/components/atlas/` (cała scena R3F) +
  `knowledge-explorer/components/hud/` (HUD) +
  `knowledge-explorer/components/atlas/data/graph.json` (dane)
- **Dane:** Generowane przez `scripts/build-graph-glossary.mjs` (z blueprintu).
  Lokalnie: `npm run graph:glossary`.
- **Wydajność:** 103 węzły / ~2000 krawędzi = lekko dla R3F (reference: 69/527).
  Wszystkie shadery instancjonowane (billboarded instanced mesh).
- **Czcionka:** Noto_Sans_Mono (już w apce) — używana w HUDzie (TermSheet, SearchBar),
  nie w 3D (brak troika-three-text).
- **Brak konfliktu z istniejącym kodem:** graf nie modyfikuje istniejących komponentów
  (AppShell, ChatWindow, SessionSidebar). Jedyna zmiana: `app/page.tsx` (wstawienie grafu).
  Graf ma własne zustand store'y, nie dotyka `hooks/`, `lib/` apki.

## Testing Requirements

- **Deterministyczne gate'y (istniejące G1–G4):**
  - G1 `tsc --noEmit` — typy grafu (three.js, R3F)
  - G2 `npm run lint` — eslint na nowych plikach
  - G3 `npm test` — unit testy atlas (są w blueprintzie: data.test, geometry.test,
    motion.test, store.test)
  - G4 `npm run build` — next build (webpack musi obsłużyć import three.js)
- **Dane grafu:** weryfikacja JSON schema — `scripts/build-graph.mjs` generuje
  poprawne dane; test `data.test.ts` waliduje strukturę.
- **Integracyjny:** `graph:glossary` generuje graph.json z NASK KB — ręczna
  weryfikacja (liczba węzłów ≈ 103, krawędzie > 500).
- **E2E (opcjonalnie):** Playwright test z blueprintu (`atlas.spec.ts`) — boot,
  search, focus, section filter. Do adaptacji.

## Implementation Notes

### Zależności do dodania

```json
{
  "dependencies": {
    "@react-three/fiber": "^9.7.0",
    "@react-three/postprocessing": "^3.0.5",
    "camera-controls": "^2.10.1",
    "dompurify": "^3.4.14",
    "marked": "^18.0.10",
    "postprocessing": "^6.39.4",
    "three": "^0.182.0",
    "zustand": "^5.0.15"
  },
  "devDependencies": {
    "@types/three": "^0.182.0",
    "d3-force-3d": "^3.0.6"
  }
}
```

### Pliki do przeniesienia z blueprintu `example/src/` do `knowledge-explorer/components/`

| Plik źródłowy | Cel | Uwagi |
|---------------|-----|-------|
| `atlas/Atlas.tsx` | `components/atlas/Atlas.tsx` | Zmienić `position: absolute` na relative (osadzenie w layout) |
| `atlas/data.ts` | `components/atlas/data.ts` | Import z `./data/graph.json` |
| `atlas/data/graph.json` | `components/atlas/data/graph.json` | Wygenerować z NASK KB |
| `atlas/store.ts` | `components/atlas/store.ts` | Bez zmian |
| `atlas/motion.ts` | `components/atlas/motion.ts` | |
| `atlas/MotionTicker.tsx` | `components/atlas/MotionTicker.tsx` | |
| `atlas/CameraRig.tsx` | `components/atlas/CameraRig.tsx` | |
| `atlas/Nodes.tsx` | `components/atlas/Nodes.tsx` | |
| `atlas/Edges.tsx` | `components/atlas/Edges.tsx` | |

| `atlas/HoverRing.tsx` | `components/atlas/HoverRing.tsx` | |
| `atlas/Particles.tsx` | `components/atlas/Particles.tsx` | |
| `atlas/PostFX.tsx` | `components/atlas/PostFX.tsx` | |
| `atlas/geometry.ts` | `components/atlas/geometry.ts` | |
| `atlas/shaders.ts` | `components/atlas/shaders.ts` | |
| `atlas/color.ts` | `components/atlas/color.ts` | |
| `atlas/easings.ts` | `components/atlas/easings.ts` | |
| `atlas/billboard.tsx` | `components/atlas/billboard.tsx` | |
| `atlas/__tests__/` | `components/atlas/__tests__/` | Unit testy |
| `hud/SearchBar.tsx` | `components/hud/SearchBar.tsx` | HUD |
| `hud/SectionChips.tsx` | `components/hud/SectionChips.tsx` | (z SearchBar.tsx) |
| `hud/TermSheet.tsx` | `components/hud/TermSheet.tsx` | |
| `hud/Markdown.tsx` | `components/hud/Markdown.tsx` | |
| `index.css` | `app/atlas.css` | Style grafu (scope: graf, nie global) |

| `scripts/build-graph-glossary.mjs` | `scripts/build-graph-glossary.mjs` | Generator danych |
| `scripts/rag-occurrences.py` | `scripts/rag-occurrences.py` | Opcjonalnie |

### `app/page.tsx` — nowy layout

```tsx
import { Suspense } from "react";
import { KnowledgeGraphPanel } from "@/components/KnowledgeGraphPanel";
import { AppShell } from "@/components/AppShell";
import { I18nProvider } from "@/hooks/useI18n";

export default function Home() {
  return (
    <Suspense>
      <I18nProvider>
        <div className="knowledge-explorer-layout">
          <KnowledgeGraphPanel />  {/* always loaded, no interaction with chat */}
          <AppShell />
        </div>
      </I18nProvider>
    </Suspense>
  );
}
```

```tsx
// components/KnowledgeGraphPanel.tsx — 'use client' with dynamic import
"use client";

import dynamic from "next/dynamic";

const AtlasCanvas = dynamic(
  () => import("@/components/atlas/AtlasCanvas"),
  { ssr: false },
);

export function KnowledgeGraphPanel() {
  return (
    <section className="knowledge-graph-panel">
      <AtlasCanvas />
    </section>
  );
}
```

### Generacja danych (npm script)

```json
{
  "scripts": {
    "graph:glossary": "node scripts/build-graph-glossary.mjs --glossary ~/.agents/knowledge/nask/glossar.md --corpus ~/.agents/knowledge/nask/ --out components/atlas/data/graph.json --min-weight 2"
  }
}
```

Oczekiwany wynik: ~103+ węzłów, 11 sekcji, ~500-2000 krawędzi (zależy od `--min-weight`).

## Documentation Requirements

- **README:** wystarczy wzmianka o grafie w istniejącym README apki.
- **Agent user-docs:** `consultant.md` (system prompt agenta) zawiera instrukcję
  opisującą użytkownikowi funkcję grafu — np. "Dostępny jest też wizualny graf wiedzy 3D
  — przeciągnij, żeby obracać; kliknij węzeł, żeby zobaczyć szczegóły".
- **Release notes:** wpis dla nowej funkcji (przy publikacji).

## Open Questions

- **Q1 — Layout na mobile:** Graf zajmuje 30% VH? Czy osobny tryb (przełącznik graf/czat)?
  Decyzja: na razie 35% VH na mobile, przewijalne.
- **Q2 — Dark mode:** Blueprint ma tylko light theme. Dodać wsparcie dla `pi-theme`?
  Decyzja: out of scope na teraz.
- **Q3 — Lead on (oryginalny #4):** Czy user nadal chce mail/kontakt/dzwonienie?
  Decyzja: Out of scope — deferred jako osobny ticket:
  https://github.com/michal-michaluk/nask/issues/15
- **Q4 — Źródło data grafu:** Czy generować z glossarza (103 termy) czy z szerszego zbioru?
  Decyzja: glossarz + co-occurrence (jak `glossary-to-graph.md`).
- **Q5 — Czcionka:** Użyć JetBrainsMono z blueprintu czy Noto_Sans_Mono (już jest w apce)?
  Decyzja: Noto_Sans_Mono — brak nowej zależności, działa od razu.

## Risks

- **R1 — three.js bundle size:** three.js + R3F to ~200 KB gzip. Next.js dynamic import
  z `ssr: false` ładuje go tylko po stronie klienta — nie wpływa na TTFB/SSR.
  Ryzyko akceptowalne.
- **R2 — Konflikt z istniejącym CSS:** Blueprint używa `index.css` (style globalne).
  Trzeba scoped CSS, żeby nie nadpisać istniejących styli apki. Rozwiązanie: CSS Modules
  lub scoped class prefix.
- **R3 — Liczba krawędzi: Oczekiwane ~2000 dla min-weight 2. Blueprint działa z 527.
  Różnica ~4×, ale geometria krawędzi jest instancjonowana (16 quadów na krawędź × 2000 =
  32k vertexów — wciąż trywialne dla WebGL).

## Spec Corrections (vs spec doc existing)

1. **§Custom agent pi** — bez zmian (graf nie dotyka agenta).
2. **§In Scope #10** — dodany punkt: Knowledge Graph Panel.
3. **§Out of Scope** — dodany: Interakcja graf ↔ czat, lead on.
4. **§Business Rules** — dodane G1–G7 (graf).
5. **§API Contract** — dodana informacja: graf to baked JSON, nie endpoint.
6. **§Testing Requirements** — dodane testy grafu z blueprintu.
7. **§Design & UI/UX** — dodany layout split, UX grafu.
8. **§Documentation Requirements** — README + docs/arch dla grafu.
9. **§Agent user-docs (L3)** — `consultant.md` (system prompt agenta) zawiera instrukcję
   opisującą użytkownikowi funkcję grafu, np. "Dostępny jest też wizualny graf wiedzy 3D
   — przeciągnij, żeby obracać; kliknij węzeł, żeby zobaczyć szczegóły". Nie modyfikuje
   innych instrukcji agenta.
