import { forwardRef, useImperativeHandle, useRef, type ReactNode } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";

interface BillboardProps {
  children?: ReactNode;
  follow?: boolean;
  lockX?: boolean;
  lockY?: boolean;
  lockZ?: boolean;
  position?: [number, number, number];
  scale?: number;
}

/**
 * Camera-facing group.
 */
export const Billboard = forwardRef<THREE.Group, BillboardProps>(function Billboard(
  { children, follow = true, lockX = false, lockY = false, lockZ = false, ...rest },
  ref,
) {
  const outer = useRef<THREE.Group>(null);
  const inner = useRef<THREE.Group>(null);
  const scratch = useRef(new THREE.Quaternion());
  const scratchMatrix = useRef(new THREE.Matrix4());

  useFrame(({ camera }) => {
    const g = inner.current;
    if (!follow || !g || !outer.current) return;
    const prev = g.rotation.clone();
    outer.current.updateMatrix();
    outer.current.updateWorldMatrix(false, false);
    scratch.current.setFromRotationMatrix(
      scratchMatrix.current.extractRotation(outer.current.matrixWorld),
    );
    camera.getWorldQuaternion(g.quaternion).premultiply(scratch.current.invert());
    if (lockX) g.rotation.x = prev.x;
    if (lockY) g.rotation.y = prev.y;
    if (lockZ) g.rotation.z = prev.z;
  });

  useImperativeHandle(ref, () => inner.current as THREE.Group, []);

  return (
    <group ref={outer} {...rest}>
      <group ref={inner}>{children}</group>
    </group>
  );
});
