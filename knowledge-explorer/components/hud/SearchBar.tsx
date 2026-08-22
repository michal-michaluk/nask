import { useEffect, useRef, useState } from "react";
import { graph, SECTION_COLORS } from "../atlas/data";
import { useJourney } from "../atlas/store";

/**
 * Search bar — the HUD entry point into the graph.
 *
 * Typing triggers a repack, straightens the edges, cuts the bokeh and
 * fits the camera to the cluster. Enter cycles matches; Escape clears;
 * "/" focuses.
 */
export function SearchBar() {
  const { query, matchSlugs, setQuery, focusNode, focusedSlug } = useJourney();
  const inputRef = useRef<HTMLInputElement>(null);
  const [matchIndex, setMatchIndex] = useState(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "/" && document.activeElement !== inputRef.current) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    globalThis.addEventListener("keydown", onKey);
    return () => globalThis.removeEventListener("keydown", onKey);
  }, []);

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === "Enter") {
      if (matchSlugs.length === 0) return;
      const next = (matchIndex + 1) % matchSlugs.length;
      setMatchIndex(next);
      focusNode(matchSlugs[next] ?? null);
    } else if (e.key === "Escape") {
      setQuery("");
      focusNode(null);
      inputRef.current?.blur();
    }
  };

  return (
    <div className="kg-search" role="search">
      <input
        ref={inputRef}
        value={query}
        onChange={(e) => {
          const value = e.target.value;
          setQuery(value);
          setMatchIndex(0);
          if (!value.trim() && focusedSlug) focusNode(null);
        }}
        onKeyDown={onKeyDown}
        placeholder="Search the graph…  ( / )"
        spellCheck={false}
        aria-label="Search the knowledge graph"
      />
      {query && (
        <button
          className="kg-search-clear"
          onClick={() => {
            setQuery("");
            if (focusedSlug) focusNode(null);
          }}
          aria-label="Clear search"
        >
          ×
        </button>
      )}
      {query && (
        <div className="kg-search-meta">
          {matchSlugs.length} match{matchSlugs.length === 1 ? "" : "es"}
          {focusedSlug ? " · Enter to cycle" : ""}
        </div>
      )}
    </div>
  );
}

/**
 * Section chips — one per section; clicking highlights that section's
 * nodes by tinting the whole frame with its duotone pair.
 */
export function SectionChips() {
  const { activeSection, setActiveSection, setOverviewSection } = useJourney();

  return (
    <div className="kg-chips" role="tablist" aria-label="Sections">
      {graph.sections.map((s) => (
        <button
          key={s.index}
          role="tab"
          aria-selected={activeSection === s.index}
          className={`kg-chip${activeSection === s.index ? " kg-chip-active" : ""}`}
          onClick={() => {
            setActiveSection(s.index);
            setOverviewSection(activeSection === s.index ? null : s.index);
          }}
          onMouseEnter={() => setOverviewSection(s.index)}
          onMouseLeave={() => {
            if (!activeSection) setOverviewSection(null);
          }}
        >
          <span
            className="kg-chip-dot"
            style={{ background: SECTION_COLORS[s.index] ?? "#4500b3" }}
          />
          {s.title}
        </button>
      ))}
    </div>
  );
}
