import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { buildEdgeRibbon } from "./geometry";
import { useJourney, useCameraSettings } from "./store";
import { slugToMotionIndex, nodeFade, nodePosTexture, nodeTexSize } from "./motion";
import { EDGE_VERT, EDGE_FRAG } from "./shaders";
import { bootEdgeFade } from "./easings";

export function Edges() {
  const meshRef = useRef<THREE.Mesh>(null);
  const matRef = useRef<THREE.ShaderMaterial>(null);
  const { geometry, ranges, brightCurrent, brightAttr, dispose } = useMemo(
    () => buildEdgeRibbon(),
    [],
  );
  const pulseStart = useRef(0);
  const lastFocus = useRef<string | null>(null);

  useEffect(() => () => dispose(), [dispose]);

  useFrame((state, dt) => {
    const mat = matRef.current;
    const { hoveredSlug, focusedSlug, query, activeSection } = useJourney.getState();

    if (focusedSlug !== lastFocus.current) {
      lastFocus.current = focusedSlug;
      pulseStart.current = state.clock.elapsedTime;
    }

    if (mat) {
      const camDist = state.camera.position.length();
      const settings = useCameraSettings.getState().settings;
      mat.uniforms.uFadeNear!.value = camDist - 0.5 * settings.nearOffset;
      mat.uniforms.uFadeFar!.value = camDist + 0.5 * settings.farOffset;
      mat.uniforms.uFadeStrength!.value = settings.strengthEdges;
      mat.uniforms.uPulseTime!.value = state.clock.elapsedTime - pulseStart.current;
      mat.uniforms.uActiveIndex!.value = focusedSlug
        ? (slugToMotionIndex.get(focusedSlug) ?? -1)
        : -1;
      mat.uniforms.uControlScale!.value = query.trim() ? 0 : 1;
    }

    const searchActive = query.trim().length > 0;
    const active = focusedSlug ?? hoveredSlug;
    const kUp = 1 - 0.16 ** dt;
    const kDown = 1 - 0.012 ** dt;
    const boot = bootEdgeFade();
    let dirty = false;

    for (const [i, r] of ranges.entries()) {
      if (!r) continue;
      let target = 0.3;
      if (searchActive) {
        const srcOn = (nodeFade[r.srcMi] ?? 0) > 0.5;
        const tgtOn = (nodeFade[r.tgtMi] ?? 0) > 0.5;
        if (srcOn && tgtOn) {
          target = active && (r.source === active || r.target === active) ? 0.6 : 0.28;
        } else {
          target = 0;
        }
      } else if (active) {
        target = r.source === active || r.target === active ? 0.6 : 0.022;
      } else if (activeSection !== null) {
        target =
          r.srcSection === activeSection && r.tgtSection === activeSection ? 0.4 : 0.02;
      }
      const cur = brightCurrent[i] ?? 0.3;
      const next = cur + (target - cur) * (target > cur ? kUp : kDown);
      brightCurrent[i] = next;
      const v = next * boot;
      const attr = brightAttr.array as Float32Array;
      if (Math.abs(v - (attr[r.start] ?? 0)) > 5e-4) {
        attr.fill(v, r.start, r.start + r.count);
        dirty = true;
      }
    }
    if (dirty) brightAttr.needsUpdate = true;
  });

  return (
    <mesh ref={meshRef} geometry={geometry} frustumCulled={false} renderOrder={1}>
      <shaderMaterial
        ref={matRef}
        uniforms={{
          uNodePos: { value: nodePosTexture },
          uTexSize: { value: new THREE.Vector2(nodeTexSize[0], nodeTexSize[1]) },
          uFadeNear: { value: 300 },
          uFadeFar: { value: 560 },
          uFadeStrength: { value: 0.85 },
          uActiveIndex: { value: -1 },
          uPulseTime: { value: 0 },
          uLineWidth: { value: 0.2 },
          uControlScale: { value: 1 },
        }}
        vertexShader={EDGE_VERT}
        fragmentShader={EDGE_FRAG}
        transparent
        depthWrite={false}
        side={THREE.DoubleSide}
        blending={THREE.NormalBlending}
      />
    </mesh>
  );
}
