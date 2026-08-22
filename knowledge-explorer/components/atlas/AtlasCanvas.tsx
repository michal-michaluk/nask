"use client";

import { Atlas } from "./Atlas";
import { SearchBar, SectionChips } from "../hud/SearchBar";
import { TermSheet } from "../hud/TermSheet";

/**
 * AtlasCanvas — the full knowledge graph panel: 3D scene + HUD overlay.
 *
 * This is the component that gets dynamically imported (ssr: false)
 * by KnowledgeGraphPanel.
 */
export default function AtlasCanvas() {
  return (
    <div className="kg-container">
      <div className="kg-canvas">
        <Atlas />
      </div>
      <div className="kg-topbar">
        <div className="kg-brand">
          <span className="kg-brand-mark" />
          <span className="kg-brand-title">Knowledge Graph</span>
          <span className="kg-brand-sub">NASK</span>
        </div>
        <SearchBar />
      </div>
      <div className="kg-chips-wrap">
        <SectionChips />
      </div>
      <TermSheet />
    </div>
  );
}
