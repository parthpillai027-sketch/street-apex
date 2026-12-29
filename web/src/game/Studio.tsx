"use client";
import { useEffect, useMemo, useState } from "react";
import { OrbitControls } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import * as THREE from "three";
import { isCarId, type CarId } from "@apex/shared";
import { F1Car } from "./F1Car";
import { surface } from "./pbr";
import { useGame } from "./store";
import { Sky } from "./world/Sky";

type View = { pos: [number, number, number]; at: [number, number, number]; fov: number };
const VIEWS: Record<string, View> = {
  rear: { pos: [0, 0.95, -9], at: [0, 0.48, 0], fov: 17 },
  rearlow: { pos: [0, 0.42, -6], at: [0, 0.46, 0], fov: 26 },
  quarter: { pos: [-3.6, 1.6, -6.2], at: [0, 0.4, -0.35], fov: 32 },
  side: { pos: [-14, 0.75, 0], at: [0, 0.5, 0.15], fov: 16 },
  front: { pos: [3.4, 1.7, 6.4], at: [0, 0.35, 0.4], fov: 34 },
  top: { pos: [0.01, 15, 0.2], at: [0, 0, 0.2], fov: 15 },
};

/** /studio?view=rear&car=malabar&livery=0&sky=golden|dusk|midnight|overcast, or cam=x,y,z,atX,atY,atZ,fov to line up with a photo */
export function Studio() {
  const [q, setQ] = useState<{ view: View; car: CarId; livery: number } | null>(null);
  useEffect(() => {
    const p = new URLSearchParams(location.search);
    const car = p.get("car");
    const c = p.get("cam")?.split(",").map(Number);
    const custom: View | null = c?.length === 7 && c.every(Number.isFinite) ? { pos: [c[0]!, c[1]!, c[2]!], at: [c[3]!, c[4]!, c[5]!], fov: c[6]! } : null;
    const sky = p.get("sky");
    useGame.getState().set({ quality: "high", timeOfDay: sky === "dusk" || sky === "midnight" || sky === "overcast" ? sky : "golden" });
    setQ({ view: custom ?? VIEWS[p.get("view") ?? ""] ?? VIEWS.rear!, car: isCarId(car) ? car : "malabar", livery: Number(p.get("livery")) || 0 });
  }, []);
  const floor = useMemo(() => surface("asphalt", {}, { vertexColors: false, color: "#5a5a5e" }), []);
  if (!q) return null;
  return (
    <div className="fixed inset-0">
      <Canvas shadows dpr={[1, 2]} camera={{ position: q.view.pos, fov: q.view.fov, near: 0.1, far: 80 }} gl={{ toneMapping: THREE.NeutralToneMapping }} onCreated={({ camera }) => camera.layers.enable(1)}>
        <Sky />
        <mesh rotation-x={-Math.PI / 2} receiveShadow>
          <planeGeometry args={[60, 60]} />
          <primitive object={floor} attach="material" />
        </mesh>
        <F1Car carId={q.car} livery={q.livery} />
        <OrbitControls target={q.view.at} maxPolarAngle={Math.PI / 2} />
      </Canvas>
    </div>
  );
}
