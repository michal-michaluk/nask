import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { graph, nodeBySlug, ACCENT } from "./data";
import { useJourney } from "./store";
import { slugToMotionIndex, nodeFade, positions } from "./motion";
import { POINT_VERT, POINT_FRAG } from "./shaders";

const SLOTS = 320;

interface Slot {
  edge: number;
  t: number;
  speed: number;
  reverse: boolean;
  on: boolean;
}

interface OrientedEdge {
  srcIdx: number;
  tgtIdx: number;
  off: [number, number, number];
  src: string;
  tgt: string;
}

export function Particles() {
  const pointsRef = useRef<THREE.Points>(null);
  const matRef = useRef<THREE.ShaderMaterial>(null);
  const slots = useRef<Slot[]>(
    Array.from({ length: SLOTS }, () => ({ edge: 0, t: 0, speed: 0, reverse: false, on: false })),
  );
  const lastActive = useRef<string | null>(null);
  const lastSearch = useRef(false);

  const { orientedEdges, edgesBySlug } = useMemo(() => {
    const edges: OrientedEdge[] = [];
    const bySlug = new Map<string, number[]>();
    for (const edge of graph.edges) {
      const a = nodeBySlug.get(edge.source);
      const b = nodeBySlug.get(edge.target);
      if (!a?.layout || !b?.layout) continue;
      const off: [number, number, number] = edge.control
        ? [
            edge.control[0] - (a.layout[0] + b.layout[0]) / 2,
            edge.control[1] - (a.layout[1] + b.layout[1]) / 2,
            edge.control[2] - (a.layout[2] + b.layout[2]) / 2,
          ]
        : [0, 0, 0];
      const idx = edges.length;
      edges.push({
        srcIdx: slugToMotionIndex.get(edge.source) ?? 0,
        tgtIdx: slugToMotionIndex.get(edge.target) ?? 0,
        off,
        src: edge.source,
        tgt: edge.target,
      });
      for (const key of [edge.source, edge.target]) {
        const list = bySlug.get(key) ?? [];
        list.push(idx);
        bySlug.set(key, list);
      }
    }
    return { orientedEdges: edges, edgesBySlug: bySlug };
  }, []);

  const { geometry, sizeArr, brightArr, posArr } = useMemo(() => {
    const pos = new Float32Array(3 * SLOTS);
    const size = new Float32Array(SLOTS).fill(5);
    const bright = new Float32Array(SLOTS);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
    g.setAttribute("aBright", new THREE.BufferAttribute(bright, 1));
    return { geometry: g, sizeArr: size, brightArr: bright, posArr: pos };
  }, []);

  useEffect(() => () => geometry.dispose(), [geometry]);

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const mat = matRef.current;
    if (mat) {
      mat.uniforms.uPixelRatio!.value = Math.min(state.gl.getPixelRatio(), 2);
    }

    const { focusedSlug, hoveredSlug, searchActive } = useJourney.getState();
    const active = focusedSlug ?? hoveredSlug;

    if (active !== lastActive.current || searchActive !== lastSearch.current) {
      lastActive.current = active;
      lastSearch.current = searchActive;
      const list = active ? (edgesBySlug.get(active) ?? []) : [];
      const usable = list.filter((edgeIdx) => {
        const e = orientedEdges[edgeIdx];
        if (!e) return false;
        const far = e.src === active ? e.tgt : e.src;
        const mi = slugToMotionIndex.get(far);
        return mi !== undefined && (nodeFade[mi] ?? 0) > 0.5;
      });
      const count = usable.length > 0 ? Math.min(SLOTS, 8 * usable.length) : 0;
      for (let i = 0; i < SLOTS; i++) {
        const slot = slots.current[i];
        if (!slot) continue;
        if (i < count && usable[i % usable.length] !== undefined) {
          const edgeIdx = usable[i % usable.length] as number;
          const e = orientedEdges[edgeIdx];
          slot.edge = edgeIdx;
          slot.reverse = e ? e.src !== active : false;
          slot.t = Math.random();
          slot.speed = 0.1 + 0.1 * Math.random();
          slot.on = true;
          sizeArr[i] = 2.4 + 1.4 * Math.random();
        } else {
          slot.on = false;
          brightArr[i] = 0;
        }
      }
      geometry.attributes.aSize!.needsUpdate = true;
    }

    for (let i = 0; i < SLOTS; i++) {
      const slot = slots.current[i];
      if (!slot) continue;
      if (!slot.on) { brightArr[i] = 0; continue; }
      slot.t += slot.speed * dt;
      if (slot.t >= 1) slot.t = 0;
      const e = orientedEdges[slot.edge];
      if (!e) continue;
      const u = slot.reverse ? 1 - slot.t : slot.t;
      const s = 3 * e.srcIdx;
      const t = 3 * e.tgtIdx;
      const sx = positions[s] ?? 0;
      const sy = positions[s + 1] ?? 0;
      const sz = positions[s + 2] ?? 0;
      const tx = positions[t] ?? 0;
      const ty = positions[t + 1] ?? 0;
      const tz = positions[t + 2] ?? 0;
      const cx = (sx + tx) / 2 + e.off[0];
      const cy = (sy + ty) / 2 + e.off[1];
      const cz = (sz + tz) / 2 + e.off[2];
      const mu = 1 - u;
      posArr[3 * i] = mu * mu * sx + 2 * mu * u * cx + u * u * tx;
      posArr[3 * i + 1] = mu * mu * sy + 2 * mu * u * cy + u * u * ty;
      posArr[3 * i + 2] = mu * mu * sz + 2 * mu * u * cz + u * u * tz;
      brightArr[i] = Math.sin(slot.t * Math.PI);
    }
    geometry.attributes.position!.needsUpdate = true;
    geometry.attributes.aBright!.needsUpdate = true;
  });

  return (
    <points ref={pointsRef} geometry={geometry} frustumCulled={false} renderOrder={3}>
      <shaderMaterial
        ref={matRef}
        uniforms={{
          uPixelRatio: { value: 1 },
          uColor: { value: new THREE.Color(ACCENT) },
        }}
        vertexShader={POINT_VERT}
        fragmentShader={POINT_FRAG}
        transparent
        depthWrite={false}
        blending={THREE.NormalBlending}
      />
    </points>
  );
}
