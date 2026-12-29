"use client";
import { useEffect, useState } from "react";
import { Environment, Lightformer, OrbitControls } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import * as THREE from "three";
import { isCarId, type CarId } from "@apex/shared";
import { F1Car } from "./F1Car";

type View = { pos: [number, number, number]; at: [number, number, number]; fov: number };
const VIEWS: Record<string, View> = {
  rear: { pos: [0, 0.95, -9], at: [0, 0.48, 0], fov: 17 },
  rearlow: { pos: [0, 0.42, -6], at: [0, 0.46, 0], fov: 26 },
  quarter: { pos: [-3.6, 1.6, -6.2], at: [0, 0.4, -0.35], fov: 32 },
  side: { pos: [-14, 0.75, 0], at: [0, 0.5, 0.15], fov: 16 },
  front: { pos: [3.4, 1.7, 6.4], at: [0, 0.35, 0.4], fov: 34 },
  top: { pos: [0.01, 15, 0.2], at: [0, 0, 0.2], fov: 15 },
};

/** /studio?view=rear&car=malabar&livery=0, or cam=x,y,z,atX,atY,atZ,fov to line up with a photo */
export function Studio() {
  const [q, setQ] = useState<{ view: View; car: CarId; livery: number } | null>(null);
  useEffect(() => {
    const p = new URLSearchParams(location.search);
    const car = p.get("car");
    const c = p.get("cam")?.split(",").map(Number);
    const custom: View | null = c?.length === 7 && c.every(Number.isFinite) ? { pos: [c[0]!, c[1]!, c[2]!], at: [c[3]!, c[4]!, c[5]!], fov: c[6]! } : null;
    setQ({ view: custom ?? VIEWS[p.get("view") ?? ""] ?? VIEWS.rear!, car: isCarId(car) ? car : "malabar", livery: Number(p.get("livery")) || 0 });
  }, []);
  if (!q) return null;
  return (
    <div className="fixed inset-0">
      <Canvas shadows dpr={[1, 2]} camera={{ position: q.view.pos, fov: q.view.fov, near: 0.1, far: 80 }} gl={{ toneMapping: THREE.NeutralToneMapping }} onCreated={({ camera }) => camera.layers.enable(1)}>
        <color attach="background" args={["#aeb3ba"]} />
        <hemisphereLight args={["#ffffff", "#8a8f98", 0.35]} />
        <directionalLight position={[-4, 8, -5]} intensity={1.7} castShadow shadow-mapSize={[2048, 2048]} shadow-camera-left={-4} shadow-camera-right={4} shadow-camera-top={4} shadow-camera-bottom={-4} />
        <directionalLight position={[5, 4, 6]} intensity={0.5} />
        <Environment resolution={256} frames={1}>
          <color attach="background" args={["#6c727b"]} />
          <Lightformer intensity={3} position={[0, 6, 0]} rotation-x={Math.PI / 2} scale={[3, 12, 1]} />
          <Lightformer intensity={1.6} position={[-7, 2.5, 0]} rotation-y={Math.PI / 2} scale={[10, 1.6, 1]} />
          <Lightformer intensity={1.6} position={[7, 2.5, 0]} rotation-y={-Math.PI / 2} scale={[10, 1.6, 1]} />
        </Environment>
        <mesh rotation-x={-Math.PI / 2} receiveShadow>
          <planeGeometry args={[60, 60]} />
          <meshStandardMaterial color="#9a9fa7" roughness={0.95} />
        </mesh>
        <F1Car carId={q.car} livery={q.livery} />
        <OrbitControls target={q.view.at} maxPolarAngle={Math.PI / 2} />
      </Canvas>
    </div>
  );
}
