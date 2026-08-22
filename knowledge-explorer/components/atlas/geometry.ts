import * as THREE from "three";
import { graph, nodeBySlug, nodeRadius, INK } from "./data";
import { slugToMotionIndex } from "./motion";

/**
 * Ribbon geometry for the bezier edges.
 *
 * Every edge becomes 16 samples along a quadratic bezier (source ->
 * control point -> target) × 2 rim vertices = 32 verts, wired into 15
 * quads (90 indices). The vertex shader ignores the `position` attribute
 * — it reconstructs each point from the motion DataTexture.
 */

const SAMPLES = 16;
const QUADS = SAMPLES - 1;
const VERTS_PER_EDGE = SAMPLES * 2;
const INDICES_PER_EDGE = QUADS * 6;

export interface EdgeRange {
  start: number;
  count: number;
  source: string;
  target: string;
  srcMi: number;
  tgtMi: number;
  srcSection: number;
  tgtSection: number;
}

export interface EdgeRibbon {
  geometry: THREE.BufferGeometry;
  ranges: EdgeRange[];
  brightCurrent: Float32Array;
  brightAttr: THREE.BufferAttribute;
  dispose: () => void;
}

const bezierPoint = (
  s: [number, number, number],
  c: [number, number, number],
  t: [number, number, number],
  u: number,
): [number, number, number] => {
  const mu = 1 - u;
  return [
    mu * mu * s[0] + 2 * mu * u * c[0] + u * u * t[0],
    mu * mu * s[1] + 2 * mu * u * c[1] + u * u * t[1],
    mu * mu * s[2] + 2 * mu * u * c[2] + u * u * t[2],
  ];
};

function arcLengthTrim(
  s: [number, number, number],
  c: [number, number, number],
  t: [number, number, number],
  srcR: number,
  tgtR: number,
): number[] | null {
  const DENSE = 24;
  const pts: [number, number, number][] = [];
  for (let k = 0; k <= DENSE; k++) pts.push(bezierPoint(s, c, t, k / DENSE));

  const arc = [0];
  for (let k = 0; k < DENSE; k++) {
    const a = pts[k] ?? [0, 0, 0];
    const b = pts[k + 1] ?? [0, 0, 0];
    arc.push((arc[k] ?? 0) + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
  }
  const total = arc[DENSE] ?? 0;
  const usable = total - srcR - tgtR;
  if (usable <= 0) return null;

  const paramAtLength = (len: number): number => {
    let k = 0;
    while (k < DENSE && (arc[k + 1] ?? 0) < len) k++;
    const seg = (arc[k + 1] ?? 0) - (arc[k] ?? 0) || 1;
    const frac = (len - (arc[k] ?? 0)) / seg;
    return (k + frac) / DENSE;
  };

  const out: number[] = [];
  for (let i = 0; i < SAMPLES; i++) {
    const len = srcR + (usable * i) / (SAMPLES - 1);
    out.push(paramAtLength(len));
  }
  return out;
}

export function buildEdgeRibbon(): EdgeRibbon {
  const edges = graph.edges.filter(
    (e) => nodeBySlug.get(e.source)?.layout && nodeBySlug.get(e.target)?.layout,
  );

  const totalVerts = VERTS_PER_EDGE * edges.length;
  const srcIdx = new Float32Array(totalVerts);
  const tgtIdx = new Float32Array(totalVerts);
  const tArr = new Float32Array(totalVerts);
  const controlOffset = new Float32Array(3 * totalVerts);
  const color = new Float32Array(3 * totalVerts);
  const side = new Float32Array(totalVerts);
  const width = new Float32Array(totalVerts);
  const bright = new Float32Array(totalVerts).fill(0.3);
  const index = new Uint32Array(INDICES_PER_EDGE * edges.length);

  const ink = new THREE.Color(INK);
  const ranges: EdgeRange[] = [];
  let v = 0;
  let iIdx = 0;

  for (const edge of edges) {
    const src = nodeBySlug.get(edge.source);
    const tgt = nodeBySlug.get(edge.target);
    if (!src || !tgt) continue;

    const m = src.layout;
    const t = tgt.layout;
    const control =
      edge.control ?? [((m[0] + t[0]) / 2), ((m[1] + t[1]) / 2), ((m[2] + t[2]) / 2)];
    const off: [number, number, number] = [
      control[0] - (m[0] + t[0]) / 2,
      control[1] - (m[1] + t[1]) / 2,
      control[2] - (m[2] + t[2]) / 2,
    ];

    const srcMi = slugToMotionIndex.get(edge.source) ?? 0;
    const tgtMi = slugToMotionIndex.get(edge.target) ?? 0;

    const us = arcLengthTrim(m, control, t, nodeRadius(src.inDegree), nodeRadius(tgt.inDegree));
    const collapsed = us === null || us.every((u) => u === 0);
    const w = collapsed
      ? 0
      : 0.75 + 0.45 * Math.min(1, Math.max(src.inDegree, tgt.inDegree) / 12);

    const start = v;
    for (let s = 0; s < SAMPLES; s++) {
      const u = us ? (us[s] ?? 0) : 0;
      for (const sgn of [-1, 1] as const) {
        srcIdx[v] = srcMi;
        tgtIdx[v] = tgtMi;
        tArr[v] = u;
        controlOffset[3 * v] = off[0];
        controlOffset[3 * v + 1] = off[1];
        controlOffset[3 * v + 2] = off[2];
        color[3 * v] = ink.r;
        color[3 * v + 1] = ink.g;
        color[3 * v + 2] = ink.b;
        side[v] = sgn;
        width[v] = w;
        v++;
      }
    }
    for (let q = 0; q < QUADS; q++) {
      const a = start + 2 * q;
      const b = a + 1;
      const c = start + (q + 1) * 2;
      const d = c + 1;
      index[iIdx++] = a;
      index[iIdx++] = c;
      index[iIdx++] = b;
      index[iIdx++] = b;
      index[iIdx++] = c;
      index[iIdx++] = d;
    }

    ranges.push({
      start,
      count: VERTS_PER_EDGE,
      source: edge.source,
      target: edge.target,
      srcMi,
      tgtMi,
      srcSection: src.section,
      tgtSection: tgt.section,
    });
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(3 * v), 3));
  geometry.setAttribute("aSrcIndex", new THREE.BufferAttribute(srcIdx, 1));
  geometry.setAttribute("aTgtIndex", new THREE.BufferAttribute(tgtIdx, 1));
  geometry.setAttribute("aT", new THREE.BufferAttribute(tArr, 1));
  geometry.setAttribute("aControlOffset", new THREE.BufferAttribute(controlOffset, 3));
  geometry.setAttribute("aColor", new THREE.BufferAttribute(color, 3));
  geometry.setAttribute("aSide", new THREE.BufferAttribute(side, 1));
  geometry.setAttribute("aWidth", new THREE.BufferAttribute(width, 1));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));

  const brightAttr = new THREE.BufferAttribute(bright, 1);
  geometry.setAttribute("aBright", brightAttr);

  return {
    geometry,
    ranges,
    brightCurrent: new Float32Array(edges.length).fill(0.3),
    brightAttr,
    dispose: () => geometry.dispose(),
  };
}
