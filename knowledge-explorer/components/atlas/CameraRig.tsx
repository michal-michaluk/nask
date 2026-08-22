import { useEffect, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import CameraControls from "camera-controls";
import { nodeBySlug, nodeRadius, graphExtent } from "./data";
import { useJourney, useBoot } from "./store";
import { repackTargetPos, repackState } from "./motion";
import { easeOutExpo } from "./easings";

CameraControls.install({ THREE });

/** camera-controls' current look target (DebugProbe / tests). */
export const cameraTarget = new THREE.Vector3();

const HALF_FOV = (50 * Math.PI) / 360;
const OVERVIEW_DIR = new THREE.Vector3(130, 100, 540).normalize();
const EXTENT = graphExtent();
const BOUNDARY = new THREE.Box3(
  new THREE.Vector3(-EXTENT * 1.1 - 20, -EXTENT * 1.1 - 20, -EXTENT * 1.1 - 20),
  new THREE.Vector3(EXTENT * 1.1 + 20, EXTENT * 1.1 + 20, EXTENT * 1.1 + 20),
);
const GRAPH_RADIUS = EXTENT;
const SWEEP_AZ = 6.6;
const SWEEP_POL = 0.6;
const SWEEP_MS = 4200;
const IDLE_DELAY_MS = 500;
const IDLE_EASE_MS = 1600;
const IDLE_SPEED = 0.045;

function overviewDistance(w: number, h: number): number {
  const a = Math.atan((w / Math.max(1, h)) * Math.tan(HALF_FOV));
  return Math.min(1200, Math.max(320, GRAPH_RADIUS / Math.sin(Math.min(HALF_FOV, a))));
}

function clusterDistance(w: number, h: number, portrait: boolean): number {
  const r = Math.max(40, repackState.fitRadius) + 30;
  const a = Math.atan((w / Math.max(1, h)) * Math.tan(HALF_FOV));
  const d = Math.min(1200, Math.max(120, r / Math.sin(Math.min(HALF_FOV, a))));
  return d * (portrait ? 1.12 : 1);
}

function lookAtDistance(controls: CameraControls, dist: number, transition: boolean): void {
  const p = new THREE.Vector3();
  controls.getPosition(p);
  const i = dist / (p.length() || 1);
  controls.setLookAt(p.x * i, p.y * i, p.z * i, 0, 0, 0, transition);
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export function CameraRig() {
  const controlsRef = useRef<CameraControls | null>(null);
  const { camera, gl, size } = useThree();
  const focusedSlug = useJourney((s) => s.focusedSlug);
  const repackTick = useJourney((s) => s.repackTick);

  const interacting = useRef(false);
  const lastInteraction = useRef(0);
  const sweep = useRef({ targetAz: 0, targetPolar: 0, start: 0, started: false, active: false });
  const firstPaint = useRef(true);
  const suppressIdleUntil = useRef(0);
  const dragVel = useRef({ az: 0, pol: 0 });
  const lastAz = useRef(0);
  const lastPol = useRef(0);

  useEffect(() => {
    // initialize timing ref (impure perf.now() must run in effect, not render)
    if (lastInteraction.current === 0) lastInteraction.current = performance.now();

    const controls = new CameraControls(camera, gl.domElement);
    controlsRef.current = controls;
    controls.dollyToCursor = true;
    controls.minDistance = 70;
    controls.maxDistance = 1200;
    controls.setBoundary(BOUNDARY);
    controls.boundaryFriction = 0.85;
    controls.mouseButtons.right = 0;
    controls.smoothTime = 0.5;
    controls.draggingSmoothTime = 0.1;
    controls.polarRotateSpeed = 0.6;
    controls.azimuthRotateSpeed = 0.6;
    controls.normalizeRotations();

    const onStart = (): void => { interacting.current = true; };
    const onEnd = (): void => {
      interacting.current = false;
      lastInteraction.current = performance.now();
    };
    controls.addEventListener("controlstart", onStart);
    controls.addEventListener("controlend", onEnd);

    const portrait = size.height >= size.width;
    const d = overviewDistance(size.width, size.height) * (portrait ? 0.52 : 0.85);
    controls.setLookAt(
      OVERVIEW_DIR.x * d, OVERVIEW_DIR.y * d, OVERVIEW_DIR.z * d,
      0, 0, 0, false,
    );

    return () => {
      controls.removeEventListener("controlstart", onStart);
      controls.removeEventListener("controlend", onEnd);
      controls.dispose();
      controlsRef.current = null;
    };
  }, [camera, gl, size.height, size.width]);

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    const portrait = size.height >= size.width;
    controls.smoothTime = 0.5;

    if (firstPaint.current) {
      firstPaint.current = false;
      suppressIdleUntil.current = performance.now() + 1100;
      lastInteraction.current = performance.now();
    }

    if (!focusedSlug) {
      if (useJourney.getState().searchActive) {
        lookAtDistance(controls, clusterDistance(size.width, size.height, portrait), true);
        return;
      }
      const d = overviewDistance(size.width, size.height) * (portrait ? 0.52 : 0.85);
      controls.setLookAt(
        OVERVIEW_DIR.x * d, OVERVIEW_DIR.y * d, OVERVIEW_DIR.z * d,
        0, 0, 0, true,
      );
      const az = controls.azimuthAngle;
      const pol = controls.polarAngle;
      sweep.current = { targetAz: az, targetPolar: pol, start: 0, started: false, active: true };
      controls.rotateTo(az - SWEEP_AZ, pol + SWEEP_POL, false);
      return;
    }

    const node = nodeBySlug.get(focusedSlug);
    if (!node?.layout) return;

    if (useJourney.getState().searchActive) {
      const p = repackTargetPos(focusedSlug);
      const dist = (EXTENT * 0.54 + 8 * nodeRadius(node.inDegree)) * (portrait ? 1.12 : 1);
      const dir = p.clone();
      if (dir.lengthSq() < 1) dir.set(0.3, 0.4, 1);
      dir.normalize().multiplyScalar(dist);
      controls.setLookAt(p.x + dir.x, p.y + dir.y, p.z + dir.z, p.x, p.y, p.z, true);
      return;
    }

    const [hx, hy, hz] = node.layout;
    let v = Math.min(1100, (EXTENT + 9 * nodeRadius(node.inDegree)) * (portrait ? 1.05 : 1));
    v *= 1 - 0.28 * (1 - Math.min(1, Math.hypot(hx, hy, hz) / (EXTENT * 0.9)));
    const dir = new THREE.Vector3(hx, hy, hz);
    if (dir.lengthSq() < 1) dir.set(0.3, 0.4, 1);
    dir.normalize().multiplyScalar(v);
    controls.setLookAt(hx + dir.x, hy + dir.y, hz + dir.z, hx, hy, hz, true);
  }, [focusedSlug, size.height, size.width]);

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    if (useJourney.getState().focusedSlug) return;
    const searchActive = useJourney.getState().searchActive;
    if (!searchActive) return;
    const portrait = size.height >= size.width;
    controls.smoothTime = 0.5;
    suppressIdleUntil.current = performance.now() + 1100;
    lookAtDistance(controls, clusterDistance(size.width, size.height, portrait), true);
  }, [repackTick, size.height, size.width]);

  useFrame((_, dt) => {
    const controls = controlsRef.current;
    if (!controls) return;
    void controls.update(dt);
    controls.getTarget(cameraTarget);
    const { focusedSlug, hoveredSlug, searchActive } = useJourney.getState();

    const s = sweep.current;
    if (s.active) {
      if (interacting.current) {
        s.active = false;
      } else if (useBoot.getState().revealed) {
        if (!s.started) { s.started = true; s.start = performance.now(); }
        const e = Math.min(1, (performance.now() - s.start) / SWEEP_MS);
        const t = easeOutExpo(e);
        controls.rotateTo(s.targetAz - SWEEP_AZ * (1 - t), s.targetPolar + SWEEP_POL * (1 - t), false);
        lastInteraction.current = performance.now();
        if (e >= 1) s.active = false;
      } else {
        lastInteraction.current = performance.now();
      }
      return;
    }

    const az = controls.azimuthAngle;
    const pol = controls.polarAngle;
    if (interacting.current) {
      const e = Math.max(1 / 120, dt);
      dragVel.current.az = clamp((az - lastAz.current) / e, -2.4, 2.4);
      dragVel.current.pol = clamp((pol - lastPol.current) / e, -2.4, 2.4);
    }
    lastAz.current = az;
    lastPol.current = pol;

    if (focusedSlug || hoveredSlug || interacting.current || searchActive ||
        performance.now() < suppressIdleUntil.current) return;

    if (Math.abs(dragVel.current.az) > 0.05 || Math.abs(dragVel.current.pol) > 0.05) {
      controls.smoothTime = 0.1;
      controls.rotate(dragVel.current.az * dt, dragVel.current.pol * dt, true);
      const decay = Math.exp(-dt / 0.6);
      dragVel.current.az *= decay;
      dragVel.current.pol *= decay;
      lastInteraction.current = performance.now();
      return;
    }

    const idle = performance.now() - lastInteraction.current;
    const y = Math.min(1, Math.max(0, (idle - IDLE_DELAY_MS) / IDLE_EASE_MS));
    if (y > 0) controls.rotate(IDLE_SPEED * dt * (y * y * (3 - 2 * y)), 0, true);
  });

  return null;
}
