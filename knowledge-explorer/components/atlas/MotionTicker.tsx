import { useEffect } from "react";
import { useFrame } from "@react-three/fiber";
import { useJourney, useBoot, useDoFSettings } from "./store";
import { stepMotion, recomputeRepack, nodeFade, slugToMotionIndex } from "./motion";

/**
 * Frame ticker (runs before everything else, priority -10):
 *  - advances the boot timeline;
 *  - steps the motion simulation once per frame;
 *  - recomputes the search repack whenever the query changes;
 *  - clears the hover state once the hovered node has faded out.
 */
export function MotionTicker() {
  const repackTick = useJourney((s) => s.repackTick);

  useEffect(() => {
    recomputeRepack();
  }, [repackTick]);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const boot = useBoot.getState();

    if (!boot.ready) boot.setReady();
    boot.setT(Math.min(1, boot.t + dt / 1.1));
    if (boot.t > 0.35 && !boot.revealed) boot.setRevealed();
    if (boot.revealed && !useDoFSettings.getState().enabled) {
      useDoFSettings.getState().set({ enabled: true });
    }

    const { hoveredSlug } = useJourney.getState();
    if (hoveredSlug) {
      const mi = slugToMotionIndex.get(hoveredSlug);
      if (mi !== undefined && (nodeFade[mi] ?? 0) < 0.5) {
        useJourney.getState().setHovered(null);
      }
    }

    stepMotion(dt);
  }, -10);

  return null;
}
