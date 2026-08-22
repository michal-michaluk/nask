import { Canvas } from "@react-three/fiber";
import { BG } from "./data";
import { CameraRig } from "./CameraRig";
import { MotionTicker } from "./MotionTicker";
import { Nodes } from "./Nodes";
import { HoverRing } from "./HoverRing";
import { Edges } from "./Edges";
import { Particles } from "./Particles";
import { PostFX } from "./PostFX";

/**
 * Atlas — the full 3D scene.
 *
 * Per spec: no Labels (troika-three-text excluded) and no DebugProbe
 * (dev-only). The Canvas uses relative positioning for embedding in
 * the page layout.
 */
export function Atlas() {
  return (
    <Canvas
      dpr={[1, 2]}
      gl={{ antialias: true, alpha: false, powerPreference: "high-performance" }}
      camera={{ position: [120, 90, 620], fov: 50, near: 0.1, far: 6000 }}
      style={{ width: "100%", height: "100%" }}
    >
      <color attach="background" args={[BG]} />
      <fog attach="fog" args={[BG, 700, 2400]} />
      <CameraRig />
      <MotionTicker />
      <Edges />
      <Nodes />
      <HoverRing />
      <Particles />
      <PostFX />
    </Canvas>
  );
}
