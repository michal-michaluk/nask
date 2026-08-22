import * as THREE from "three";
import { graph, nodeRadius, nodeWeight } from "./data";
import { useJourney } from "./store";

/**
 * Motion system — CPU spring simulation feeding a GPU DataTexture.
 *
 * The baked layout (`restPositions`) is the rest state. Search repack and
 * section filters add an offset per node; every frame each node eases
 * toward `restPositions + repackOffset` (exponential approach, frame-rate
 * independent). Current positions are written into a Float32Array that is
 * uploaded to the GPU as a `DataTexture` (`uNodePos`), which the node,
 * edge and particle shaders sample to place geometry.
 */

export const MOTION_COUNT = graph.nodes.length;

export const slugToMotionIndex: ReadonlyMap<string, number> = new Map(
  graph.nodes.map((n, i) => [n.slug, i]),
);

/** Baked 3D layout — the rest state (source of truth for positions). */
export const restPositions = new Float32Array(3 * MOTION_COUNT);
for (const [i, n] of graph.nodes.entries()) {
  restPositions[3 * i] = n.layout[0];
  restPositions[3 * i + 1] = n.layout[1];
  restPositions[3 * i + 2] = n.layout[2];
}

/** Current animated positions (spring toward rest + repack). */
export const positions = new Float32Array(restPositions);

/** Per-node radius (nodeRadius(inDegree)) — texel alpha for the GPU. */
export const nodeRadii = new Float32Array(MOTION_COUNT);
for (const [i, n] of graph.nodes.entries()) nodeRadii[i] = nodeRadius(n.inDegree);

/** Per-node label lift — labels float this far above their node. */
export const labelLift = new Float32Array(MOTION_COUNT);
for (const [i, n] of graph.nodes.entries()) {
  const r = nodeRadius(n.inDegree);
  const size = 2.1 + 2 * nodeWeight(n.inDegree);
  labelLift[i] = r * 0.75 + size * 0.4 + 0.5;
}

/** Per-node motion fade 0..1 (search dims non-matches). */
export const nodeFade = new Float32Array(MOTION_COUNT).fill(1);

/** Repack offset added to rest positions while a search is active. */
const repackOffset = new Float32Array(3 * MOTION_COUNT);
const fadeTarget = new Float32Array(MOTION_COUNT).fill(1);

export interface RepackState {
  /** Bounding radius of the matched cluster (camera fit target). */
  fitRadius: number;
}
export const repackState: RepackState = { fitRadius: 160 };

// ── GPU texture ────────────────────────────────────────────────────────────

const TEX_DIM = Math.ceil(Math.sqrt(MOTION_COUNT));
export const nodeTexSize = [TEX_DIM, TEX_DIM] as const;

export const texData = new Float32Array(TEX_DIM * TEX_DIM * 4);
for (let i = 0; i < MOTION_COUNT; i++) {
  texData[4 * i] = restPositions[3 * i] ?? 0;
  texData[4 * i + 1] = restPositions[3 * i + 1] ?? 0;
  texData[4 * i + 2] = restPositions[3 * i + 2] ?? 0;
  texData[4 * i + 3] = nodeRadii[i] ?? 2.2;
}

export const nodePosTexture = new THREE.DataTexture(
  texData,
  TEX_DIM,
  TEX_DIM,
  THREE.RGBAFormat,
  THREE.FloatType,
);
nodePosTexture.minFilter = THREE.NearestFilter;
nodePosTexture.magFilter = THREE.NearestFilter;
nodePosTexture.needsUpdate = true;

// ── helpers ────────────────────────────────────────────────────────────────

const idx = (slug: string): number => slugToMotionIndex.get(slug) ?? 0;

const set3 = (arr: Float32Array, i: number, x: number, y: number, z: number): void => {
  arr[3 * i] = x;
  arr[3 * i + 1] = y;
  arr[3 * i + 2] = z;
};

// ── repack ─────────────────────────────────────────────────────────────────

/**
 * Recompute repack targets. Called when the search query changes.
 */
export function recomputeRepack(): void {
  const { searchActive, matchSlugs } = useJourney.getState();
  const matches = new Set(matchSlugs);

  if (!searchActive || matches.size === 0) {
    repackOffset.fill(0);
    fadeTarget.fill(1);
    repackState.fitRadius = 160;
    return;
  }

  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (const slug of matches) {
    const i = idx(slug);
    cx += restPositions[3 * i] ?? 0;
    cy += restPositions[3 * i + 1] ?? 0;
    cz += restPositions[3 * i + 2] ?? 0;
  }
  cx /= matches.size;
  cy /= matches.size;
  cz /= matches.size;

  let maxR = 0;
  for (const [i, n] of graph.nodes.entries()) {
    const x = restPositions[3 * i] ?? 0;
    const y = restPositions[3 * i + 1] ?? 0;
    const z = restPositions[3 * i + 2] ?? 0;
    const dx = x - cx;
    const dy = y - cy;
    const dz = z - cz;
    if (matches.has(n.slug)) {
      set3(repackOffset, i, -dx * 0.65, -dy * 0.65, -dz * 0.65 + 90);
      fadeTarget[i] = 1;
      maxR = Math.max(maxR, Math.hypot(dx * 0.35, dy * 0.35, dz * 0.35));
    } else {
      set3(repackOffset, i, dx * 2.6, dy * 2.6, dz * 2.6);
      fadeTarget[i] = 0.03;
    }
  }
  repackState.fitRadius = Math.max(40, maxR + 30);
}

// ── per-frame step ─────────────────────────────────────────────────────────

const SPRING_K = 4;
const FADE_IN = 4.5;
const FADE_OUT = 1.8;

/** Advance the simulation by `dt` seconds; call once per frame. */
export function stepMotion(dt: number): void {
  const k = 1 - Math.exp(-dt * SPRING_K);
  const kIn = 1 - Math.exp(-dt * FADE_IN);
  const kOut = 1 - Math.exp(-dt * FADE_OUT);

  for (let i = 0; i < MOTION_COUNT; i++) {
    const tx = (restPositions[3 * i] ?? 0) + (repackOffset[3 * i] ?? 0);
    const ty = (restPositions[3 * i + 1] ?? 0) + (repackOffset[3 * i + 1] ?? 0);
    const tz = (restPositions[3 * i + 2] ?? 0) + (repackOffset[3 * i + 2] ?? 0);
    const px = positions[3 * i] ?? 0;
    const py = positions[3 * i + 1] ?? 0;
    const pz = positions[3 * i + 2] ?? 0;
    positions[3 * i] = px + (tx - px) * k;
    positions[3 * i + 1] = py + (ty - py) * k;
    positions[3 * i + 2] = pz + (tz - pz) * k;

    const target = fadeTarget[i] ?? 1;
    const current = nodeFade[i] ?? 1;
    nodeFade[i] = current + (target - current) * (target > current ? kIn : kOut);

    texData[4 * i] = positions[3 * i] ?? 0;
    texData[4 * i + 1] = positions[3 * i + 1] ?? 0;
    texData[4 * i + 2] = positions[3 * i + 2] ?? 0;
    texData[4 * i + 3] = nodeRadii[i] ?? 2.2;
  }
  nodePosTexture.needsUpdate = true;
}

/** Current animated position of a node. */
export function nodePos(slug: string): THREE.Vector3 {
  const i = idx(slug);
  return new THREE.Vector3(
    positions[3 * i] ?? 0,
    positions[3 * i + 1] ?? 0,
    positions[3 * i + 2] ?? 0,
  );
}

/** Current animated position + label lift. */
export function labelPos(slug: string, out: THREE.Vector3): THREE.Vector3 {
  const i = idx(slug);
  return out.set(
    positions[3 * i] ?? 0,
    (positions[3 * i + 1] ?? 0) + (labelLift[i] ?? 0),
    positions[3 * i + 2] ?? 0,
  );
}

/**
 * The node's *settled* position (rest + repack offset) — where the spring
 * is heading.
 */
export function repackTargetPos(slug: string): THREE.Vector3 {
  const i = idx(slug);
  return new THREE.Vector3(
    (restPositions[3 * i] ?? 0) + (repackOffset[3 * i] ?? 0),
    (restPositions[3 * i + 1] ?? 0) + (repackOffset[3 * i + 1] ?? 0),
    (restPositions[3 * i + 2] ?? 0) + (repackOffset[3 * i + 2] ?? 0),
  );
}
