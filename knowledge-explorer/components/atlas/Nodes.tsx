import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { graph, neighborsOf, nodeRadius, BG, NODE_COLORS } from "./data";
import { useJourney, useCameraSettings } from "./store";
import { nodePosTexture, nodeTexSize, slugToMotionIndex, nodeFade, positions } from "./motion";
import { NODE_VERT, NODE_FRAG } from "./shaders";

export function Nodes() {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const matRef = useRef<THREE.ShaderMaterial>(null);
  const { camera, gl } = useThree();
  const setHovered = useJourney((s) => s.setHovered);
  const focusNode = useJourney((s) => s.focusNode);

  const nodes = useMemo(() => graph.nodes.filter((n) => n.layout), []);
  const count = nodes.length;
  const stateCur = useRef(new Float32Array(count).fill(1));
  const searchEase = useRef(0);

  const { geometry, stateAttr } = useMemo(() => {
    const g = new THREE.PlaneGeometry(1, 1);
    const color = new Float32Array(3 * count);
    const state = new Float32Array(count).fill(1);
    const index = new Float32Array(count);
    nodes.forEach((n, i) => {
      const sectionColor = new THREE.Color(NODE_COLORS[n.section] ?? "#4500b3");
      color[3 * i] = sectionColor.r;
      color[3 * i + 1] = sectionColor.g;
      color[3 * i + 2] = sectionColor.b;
      index[i] = slugToMotionIndex.get(n.slug) ?? 0;
    });
    g.setAttribute("aColor", new THREE.InstancedBufferAttribute(color, 3));
    g.setAttribute("aState", new THREE.InstancedBufferAttribute(state, 1));
    g.setAttribute("aIndex", new THREE.InstancedBufferAttribute(index, 1));
    return { geometry: g, stateAttr: g.getAttribute("aState") as THREE.InstancedBufferAttribute };
  }, [nodes, count]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const m = new THREE.Matrix4();
    for (let i = 0; i < count; i++) mesh.setMatrixAt(i, m);
    mesh.instanceMatrix.needsUpdate = true;
  }, [count]);

  // manual screen-space picking
  useEffect(() => {
    const el = gl.domElement;
    const v = new THREE.Vector3();
    let downX = 0;
    let downY = 0;
    let raf = 0;

    const pick = (px: number, py: number): string | null => {
      const rect = el.getBoundingClientRect();
      const x = px - rect.left;
      const y = py - rect.top;
      const halfH = rect.height / 2;
      const f = Math.tan((((camera as THREE.PerspectiveCamera).fov ?? 50) * 0.5 * Math.PI) / 180);
      let best: string | null = null;
      let bestDist = Infinity;
      for (const node of nodes) {
        const mi = slugToMotionIndex.get(node.slug) ?? 0;
        if ((nodeFade[mi] ?? 0) < 0.5) continue;
        v.set(
          positions[3 * mi] ?? 0,
          positions[3 * mi + 1] ?? 0,
          positions[3 * mi + 2] ?? 0,
        );
        const dist = camera.position.distanceTo(v);
        v.project(camera);
        if (v.z > 1) continue;
        const sx = (0.5 * v.x + 0.5) * rect.width;
        const sy = (-(0.5 * v.y) + 0.5) * rect.height;
        const r = (nodeRadius(node.inDegree) * halfH) / (dist * f);
        const d = Math.hypot(x - sx, y - sy);
        if (d < 1.3 * r && d < bestDist) {
          bestDist = d;
          best = node.slug;
        }
      }
      return best;
    };

    const onMove = (ev: PointerEvent): void => {
      if (raf) return;
      raf = globalThis.requestAnimationFrame(() => {
        raf = 0;
        const slug = pick(ev.clientX, ev.clientY);
        el.style.cursor = slug ? "pointer" : "auto";
        setHovered(slug);
      });
    };
    const onDown = (ev: PointerEvent): void => { downX = ev.clientX; downY = ev.clientY; };
    const onUp = (ev: PointerEvent): void => {
      if (Math.hypot(ev.clientX - downX, ev.clientY - downY) > 6) return;
      const slug = pick(ev.clientX, ev.clientY);
      if (slug) {
        focusNode(slug);
      } else {
        const { focusedSlug, searchActive } = useJourney.getState();
        if (focusedSlug && searchActive) useJourney.getState().resetSearch();
      }
    };
    const onLeave = (): void => { setHovered(null); el.style.cursor = "auto"; };

    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointerleave", onLeave);
    return () => {
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointerleave", onLeave);
    };
  }, [gl, camera, nodes, setHovered, focusNode]);

  useFrame((state, dt) => {
    const mat = matRef.current;
    if (mat) {
      const camDist = state.camera.position.length();
      const settings = useCameraSettings.getState().settings;
      const searchActive = useJourney.getState().searchActive;
      const se = searchEase.current;
      searchEase.current = se + ((searchActive ? 1 : 0) - se) * (1 - 9e-4 ** dt);
      mat.uniforms.uFadeNear!.value = camDist - (settings.nearOffset + settings.searchNear * searchEase.current);
      mat.uniforms.uFadeFar!.value = camDist + settings.farOffset;
      mat.uniforms.uFadeStrength!.value = settings.strengthNodes * (1 - settings.searchCut * searchEase.current);
      mat.uniforms.uFocalDepth!.value = camDist;
    }

    const { hoveredSlug, focusedSlug, activeSection } = useJourney.getState();
    const active = focusedSlug ?? hoveredSlug;
    const neighbours = active ? neighborsOf(active) : null;
    const kUp = 1 - 0.16 ** dt;
    const kDown = 1 - 0.012 ** dt;
    const arr = stateAttr.array as Float32Array;
    const cur = stateCur.current;
    for (let i = 0; i < count; i++) {
      const node = nodes[i];
      if (!node) continue;
      let target = 1;
      if (active) {
        if (node.slug === active) target = 2;
        else if (neighbours?.has(node.slug)) target = 1.3;
        else target = focusedSlug ? 0.035 : 0.12;
      } else if (activeSection !== null) {
        target = node.section === activeSection ? 1.4 : 0.12;
      }
      const c = cur[i] ?? 1;
      cur[i] = c + (target - c) * (target > c ? kUp : kDown);
      arr[i] = cur[i] ?? 1;
    }
    stateAttr.needsUpdate = true;
  });

  return (
    <instancedMesh ref={meshRef} args={[geometry, undefined, count]} frustumCulled={false} renderOrder={2}>
      <shaderMaterial
        ref={matRef}
        uniforms={{
          uNodePos: { value: nodePosTexture },
          uTexSize: { value: new THREE.Vector2(nodeTexSize[0], nodeTexSize[1]) },
          uPaper: { value: new THREE.Color(BG) },
          uFadeNear: { value: 300 },
          uFadeFar: { value: 560 },
          uFadeStrength: { value: 0.82 },
          uFocalDepth: { value: 600 },
        }}
        vertexShader={NODE_VERT}
        fragmentShader={NODE_FRAG}
      />
    </instancedMesh>
  );
}
