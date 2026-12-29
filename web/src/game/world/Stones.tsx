"use client";
import { useMemo } from "react";
import * as THREE from "three";
import { DAMAGE, roadHeight, trackPoint } from "@apex/shared";
import { Instances } from "../Instances";
import { rng, tinted, type Place } from "../geo";
import { surface } from "../pbr";

/** A chipped lump of road metal, about one unit across. */
function stone(seed: number) {
  const g = new THREE.IcosahedronGeometry(0.5, 1);
  const p = g.getAttribute("position") as THREE.BufferAttribute;
  const seen = new Map<string, number>();
  const r = rng(seed);
  for (let i = 0; i < p.count; i++) {
    const key = [p.getX(i), p.getY(i), p.getZ(i)].map((n) => n.toFixed(3)).join();
    if (!seen.has(key)) seen.set(key, 0.72 + r() * 0.5);
    const k = seen.get(key)!;
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.72, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return tinted(g);
}

/** Loose stones knocked out of the potholes: most still in the hole or round its rim, a few further off. */
export function Stones() {
  const shapes = useMemo(() => [stone(1), stone(2), stone(3)], []);
  const mat = useMemo(() => surface("gravel", { metres: 0.35, tint: 0.7, bump: 0.8 }), []);
  const places = useMemo(() => {
    const r = rng(404);
    const out: Place[][] = [[], [], []];
    const grey = ["#8d8880", "#a39a8c", "#77736e", "#5f5c5a", "#b3a894"];
    for (const d of DAMAGE) {
      if (d.type !== "pothole") continue;
      const n = Math.round(10 + d.hu * d.hv * 14);
      for (let i = 0; i < n; i++) {
        const far = r() < 0.2;
        const a = r() * Math.PI * 2;
        const reach = far ? 1 + r() * 0.8 : 0.15 + r() * 0.75;
        const s = d.s + Math.cos(a) * reach * d.hu;
        const lateral = d.lateral + Math.sin(a) * reach * d.hv;
        const size = (far ? 0.02 : 0.03) + r() ** 3 * (far ? 0.03 : 0.085);
        const p = trackPoint(s, lateral);
        out[i % 3]!.push({ x: p.x, z: p.z, y: roadHeight(s, lateral) + size * 0.22, ry: r() * 6.28, scale: size, color: grey[Math.floor(r() * grey.length)] });
      }
    }
    return out;
  }, []);
  return shapes.map((g, i) => <Instances key={i} geometry={g} material={mat} places={places[i]!} receiveShadow layer={1} />);
}
