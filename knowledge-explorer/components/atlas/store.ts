import { create } from "zustand";
import { graph, nodeBySlug } from "./data";

/**
 * Global interaction state — the single channel between the DOM HUD
 * (search box, section chips, term sheet) and the 3D scene. Scene
 * components read these values every frame; HUD components write them.
 */

export interface JourneyState {
  /** Node currently opened (fly-to target, term sheet open). */
  focusedSlug: string | null;
  /** Node under the pointer (no camera move, DoF + brightness follow it). */
  hoveredSlug: string | null;
  /** Active curriculum-section filter (HUD chips). */
  activeSection: number | null;
  /** Chips are engaged -> tint the duotone with the section's colour pair. */
  sectionColorOn: boolean;
  /** Section used for tinting when nothing is focused (overview view). */
  overviewSection: number | null;
  /** Raw search input. Non-empty -> repack + straight edges + bokeh cut. */
  query: string;
  /** Slugs matching the query. */
  matchSlugs: string[];
  /** Derived: query non-empty. */
  searchActive: boolean;
  /** Bumped on every repack so scenes can react to a new layout. */
  repackTick: number;
  /** Term sheet expanded (mobile). */
  sheetExpanded: boolean;

  setHovered: (slug: string | null) => void;
  focusNode: (slug: string | null) => void;
  resetSearch: () => void;
  setActiveSection: (index: number | null) => void;
  setOverviewSection: (index: number | null) => void;
  setSectionColorOn: (on: boolean) => void;
  setQuery: (query: string) => void;
  setSheetExpanded: (expanded: boolean) => void;
}

export const useJourney = create<JourneyState>((set, get) => ({
  focusedSlug: null,
  hoveredSlug: null,
  activeSection: null,
  sectionColorOn: false,
  overviewSection: null,
  query: "",
  matchSlugs: [],
  searchActive: false,
  repackTick: 0,
  sheetExpanded: false,

  setHovered: (slug) => set({ hoveredSlug: slug }),
  focusNode: (slug) => {
    const { focusedSlug, searchActive } = get();
    const next = focusedSlug === slug ? null : slug;
    set({
      focusedSlug: next,
      sheetExpanded: Boolean(next && searchActive),
      activeSection: null,
      sectionColorOn: false,
      overviewSection: null,
    });
  },
  resetSearch: () => set({ query: "", matchSlugs: [], searchActive: false, repackTick: get().repackTick + 1 }),
  setActiveSection: (index) =>
    set((s) => {
      const engaging = index !== null && s.activeSection !== index;
      return {
        activeSection: s.activeSection === index ? null : index,
        sectionColorOn: engaging,
        focusedSlug: engaging ? null : s.focusedSlug,
        sheetExpanded: engaging ? false : s.sheetExpanded,
      };
    }),
  setOverviewSection: (index) => set({ overviewSection: index }),
  setSectionColorOn: (on) => set({ sectionColorOn: on }),
  setQuery: (query) => {
    const q = query.trim().toLowerCase();
    const matchSlugs = q
      ? graph.nodes
          .filter(
            (n) =>
              n.title.toLowerCase().includes(q) ||
              n.slug.includes(q) ||
              n.description.toLowerCase().includes(q) ||
              n.aliases.some((a) => a.toLowerCase().includes(q)),
          )
          .map((n) => n.slug)
      : [];
    set({
      query,
      matchSlugs,
      searchActive: q.length > 0,
      repackTick: get().repackTick + 1,
    });
  },
  setSheetExpanded: (expanded) => set({ sheetExpanded: expanded }),
}));

// ── boot animation ─────────────────────────────────────────────────────────

export interface BootState {
  /** First frame rendered (camera controls exist). */
  ready: boolean;
  /** Content revealed (camera sweep may start, DoF enabled). */
  revealed: boolean;
  /** Boot timeline 0..1, advanced by MotionTicker (~1.1s). */
  t: number;
  setReady: () => void;
  setRevealed: () => void;
  setT: (t: number) => void;
}

export const useBoot = create<BootState>((set) => ({
  ready: false,
  revealed: false,
  t: 0,
  setReady: () => set({ ready: true }),
  setRevealed: () => set({ revealed: true }),
  setT: (t) => set({ t }),
}));

// ── camera + postprocessing tuning ─────────────────────────────────────────

export interface CameraSettings {
  /** Distance fade window: starts this far *before* the camera. */
  nearOffset: number;
  /** Distance fade window: ends this far *beyond* the camera. */
  farOffset: number;
  strengthNodes: number;
  strengthEdges: number;
  strengthLabels: number;
  /** Search pulls the fade window in by this much. */
  searchNear: number;
  /** How much search fades content / cuts bokeh. */
  searchCut: number;
}

export const useCameraSettings = create<{ settings: CameraSettings }>(() => ({
  settings: {
    nearOffset: 35,
    farOffset: 200,
    strengthNodes: 0.82,
    strengthEdges: 0.85,
    strengthLabels: 0.95,
    searchNear: 90,
    searchCut: 0.78,
  },
}));

export interface DoFSettings {
  enabled: boolean;
  /** DoF focus-range at rest (world units). */
  restRange: number;
  /** DoF focus-range when a node is focused. */
  focusRange: number;
  /** DoF focus-range while hovering a node. */
  hoverRange: number;
  /** Bokeh strength at rest. */
  restBokeh: number;
  /** Bokeh strength when focused. */
  focusBokeh: number;
  /** Bokeh cut applied during search. */
  searchCut: number;
  set: (patch: Partial<DoFSettings>) => void;
}

export const useDoFSettings = create<DoFSettings>((set) => ({
  enabled: false,
  restRange: 95,
  focusRange: 55,
  hoverRange: 120,
  restBokeh: 1.3,
  focusBokeh: 2.2,
  searchCut: 0.85,
  set: (patch) => set(patch),
}));

export function nodeDescription(slug: string | null): string {
  if (!slug) return "";
  return nodeBySlug.get(slug)?.description ?? "";
}
