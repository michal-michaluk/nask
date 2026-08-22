import { useBoot } from "./store";

/** Ease-out exponential. */
export const easeOutExpo = (t: number): number => (t >= 1 ? 1 : 1 - 2 ** (-10 * t));

/** Hermite smoothstep over an arbitrary interval. */
export function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0 || 1)));
  return t * t * (3 - 2 * t);
}

export const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

/** Boot fade for nodes/edges: starts after 20% of the boot timeline. */
export function bootFade(): number {
  return easeOutExpo(Math.max(0, useBoot.getState().t - 0.2));
}

/** Boot fade for edges: linear ramp between 45% and 100% of the timeline. */
export function bootEdgeFade(): number {
  return clamp01((useBoot.getState().t - 0.45) / 0.55);
}

/** Boot fade for labels: smoothstep between 62% and 100%. */
export function bootLabelFade(): number {
  return smoothstep(0.62, 1, useBoot.getState().t);
}
