import { forwardRef, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { EffectComposer, DepthOfField, Noise } from "@react-three/postprocessing";
import { Effect, BlendFunction, type DepthOfFieldEffect } from "postprocessing";
import {
  nodeBySlug,
  neighborsOf,
  SECTION_COLORS,
  SECTION_PAPERS,
  NEUTRAL_INK,
  BG,
} from "./data";
import { useJourney, useDoFSettings, useCameraSettings } from "./store";
import { positions, slugToMotionIndex } from "./motion";
import { DUOTONE_FRAG } from "./shaders";
import { okLabLerp } from "./color";
import { bootFade } from "./easings";

class DuotoneEffect extends Effect {
  constructor() {
    super("DuotoneEffect", DUOTONE_FRAG, {
      uniforms: new Map([
        ["shadow", new THREE.Uniform(new THREE.Color(NEUTRAL_INK))],
        ["highlight", new THREE.Uniform(new THREE.Color(BG))],
      ]),
    });
  }

  get shadow(): THREE.Color {
    return this.uniforms.get("shadow")?.value as THREE.Color;
  }

  get highlight(): THREE.Color {
    return this.uniforms.get("highlight")?.value as THREE.Color;
  }
}

const Duotone = forwardRef<DuotoneEffect>(function Duotone(_, ref) {
  const effectRef = useRef<DuotoneEffect | null>(null);
  if (!effectRef.current) effectRef.current = new DuotoneEffect();
  return <primitive ref={ref} object={effectRef.current} dispose={null} />;
});

function nodePosAt(mi: number): THREE.Vector3 {
  return new THREE.Vector3(
    positions[3 * mi] ?? 0,
    positions[3 * mi + 1] ?? 0,
    positions[3 * mi + 2] ?? 0,
  );
}

export function PostFX() {
  const dofRef = useRef<DepthOfFieldEffect | null>(null);
  const duotoneRef = useRef<DuotoneEffect>(null);

  const shadow = useRef(new THREE.Color(NEUTRAL_INK));
  const highlight = useRef(new THREE.Color(BG));
  const targetShadow = useRef(new THREE.Color(NEUTRAL_INK));
  const targetHighlight = useRef(new THREE.Color(BG));
  const focusAmount = useRef(0);
  const hoverAmount = useRef(0);
  const searchEase = useRef(0);
  const bokehCur = useRef(0);

  useFrame((state, dt) => {
    const dof = dofRef.current;
    const duotone = duotoneRef.current;
    const { focusedSlug, hoveredSlug, searchActive, sectionColorOn, overviewSection } =
      useJourney.getState();
    const dofS = useDoFSettings.getState();
    const camS = useCameraSettings.getState().settings;

    if (duotone) {
      const section = focusedSlug ? nodeBySlug.get(focusedSlug)?.section : overviewSection;
      const tint =
        sectionColorOn && section !== null && section !== undefined && section >= 0;
      targetShadow.current.set(tint ? (SECTION_COLORS[section] ?? NEUTRAL_INK) : NEUTRAL_INK);
      targetHighlight.current.set(tint ? (SECTION_PAPERS[section] ?? BG) : BG);
      const k = 1 - Math.exp(-dt / 0.4);
      okLabLerp(shadow.current, shadow.current, targetShadow.current, k);
      okLabLerp(highlight.current, highlight.current, targetHighlight.current, k);
      duotone.shadow.copy(shadow.current);
      duotone.highlight.copy(highlight.current);
    }

    if (dof) {
      const camDist = state.camera.position.length();
      focusAmount.current +=
        ((focusedSlug ? 1 : 0) - focusAmount.current) * (1 - Math.exp(-dt / 0.26));
      hoverAmount.current +=
        ((!focusedSlug && hoveredSlug ? 1 : 0) - hoverAmount.current) * (1 - Math.exp(-dt / 0.26));
      const S = focusAmount.current;
      const W = hoverAmount.current;

      const distTo = (mi: number): number => state.camera.position.distanceTo(nodePosAt(mi));

      const p = camDist - camS.nearOffset - dofS.restRange;
      let g = p;
      if (focusedSlug) {
        const mi = slugToMotionIndex.get(focusedSlug);
        if (mi !== undefined) g = distTo(mi);
      }
      let y = p;
      let x = dofS.restRange;
      if (!focusedSlug && hoveredSlug) {
        const mi = slugToMotionIndex.get(hoveredSlug);
        if (mi !== undefined) {
          let min = distTo(mi);
          let max = min;
          for (const n of neighborsOf(hoveredSlug)) {
            const nmi = slugToMotionIndex.get(n);
            if (nmi === undefined) continue;
            const d = distTo(nmi);
            if (d < min) min = d;
            if (d > max) max = d;
          }
          y = (min + max) / 2;
          x = Math.min(dofS.hoverRange, (max - min) / 2 + 16);
        }
      }

      let U = p + (y - p) * W;
      let O = dofS.restRange + (x - dofS.restRange) * W;
      U += (g - U) * S;
      O += (dofS.focusRange - O) * S;

      const se = searchEase.current;
      searchEase.current = se + ((searchActive ? 1 : 0) - se) * (1 - 9e-4 ** dt);
      const E = searchEase.current;

      const A = dofS.restBokeh + (dofS.focusBokeh - dofS.restBokeh) * S;
      const k = bootFade();
      const M = dofS.enabled ? A * (1 - dofS.searchCut * E) * k : 0;
      bokehCur.current += (M - bokehCur.current) * (1 - Math.exp(-dt / 0.3));

      dof.cocMaterial.focusDistance = Math.max(0.1, U);
      dof.cocMaterial.focusRange = Math.max(1, O);
      dof.bokehScale = bokehCur.current;
    }
  });

  const dofEnabled = useDoFSettings((s) => s.enabled);

  return (
    <EffectComposer multisampling={4}>
      {dofEnabled && (
        <DepthOfField ref={dofRef} focusDistance={0.5} focusRange={95} bokehScale={0} />
      )}
      <Duotone ref={duotoneRef} />
      <Noise premultiply blendFunction={BlendFunction.SOFT_LIGHT} opacity={0.16} />
    </EffectComposer>
  );
}
