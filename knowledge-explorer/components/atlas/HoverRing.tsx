import { useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { graph, nodeRadius, NEUTRAL_INK } from "./data";
import { useJourney } from "./store";
import { nodePos } from "./motion";
import { Billboard } from "./billboard";

export const ringWorldPos = new THREE.Vector3();
export const ringWorldScale = new THREE.Vector3();

export function HoverRing() {
  const anchorRef = useRef<THREE.Group>(null);
  const ringRef = useRef<THREE.Mesh>(null);
  const opacity = useRef(0);
  const scale = useRef(1);

  const geometry = useMemo(() => new THREE.RingGeometry(1.22, 1.3, 64), []);

  useFrame((_, dt) => {
    const anchor = anchorRef.current;
    if (!anchor) return;
    const { focusedSlug, hoveredSlug } = useJourney.getState();
    const slug = focusedSlug ?? hoveredSlug;
    const target = slug ? 1 : 0;
    const k = 1 - Math.exp(-dt * 6);
    opacity.current += (target - opacity.current) * k;
    scale.current += ((slug ? 1 : 1.15) - scale.current) * k;

    const pos = nodePos(slug as string);
    anchor.position.copy(pos);
    anchor.getWorldPosition(ringWorldPos);
    anchor.getWorldScale(ringWorldScale);

    const ring = ringRef.current;
    if (!ring) return;
    if (opacity.current < 0.01) {
      ring.visible = false;
      return;
    }
    ring.visible = true;

    const node = graph.nodes.find((n) => n.slug === slug);
    const r = (node ? nodeRadius(node.inDegree) : 2.2) * scale.current;
    anchor.scale.setScalar(r);

    (ring.material as THREE.MeshBasicMaterial).opacity = opacity.current * 0.5;
  });

  return (
    <group ref={anchorRef}>
      <Billboard>
        <mesh ref={ringRef} geometry={geometry} renderOrder={4} visible={false}>
          <meshBasicMaterial
            color={NEUTRAL_INK}
            transparent
            opacity={0}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
      </Billboard>
    </group>
  );
}
