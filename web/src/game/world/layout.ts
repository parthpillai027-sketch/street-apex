import { TRACK, TRACK_LENGTH, deltaS, trackPoint } from "@apex/shared";
import { rng } from "../geo";

/** Arc-length ranges of the circuit's districts, in metres. */
export const COAST = { from: 6, to: 1236 };
export const METRO = { from: 1690, to: 2170 };

export const heading = (s: number) => trackPoint(s).heading;

/** Distance from a point to the nearest centreline sample. */
export function clearance(x: number, z: number) {
  let d = Infinity;
  for (let i = 0; i < TRACK.samples.length; i += 3) {
    const p = TRACK.samples[i]!;
    d = Math.min(d, (p.x - x) ** 2 + (p.z - z) ** 2);
  }
  return Math.sqrt(d);
}

export interface Lot {
  x: number;
  z: number;
  /** building front (+z) faces the road */
  ry: number;
  s: number;
  side: number;
  variant: number;
  color: string;
  district: "coast" | "city";
}

const PASTELS = ["#f1dfc0", "#e9c9a6", "#f3d8c7", "#cfe0d2", "#f2e6a9", "#e7b9a6", "#d9d3e6", "#f0efe4", "#bcd8d8"];

/** Building plots along both sides of the loop, skipping any that would touch the road or each other. */
export function buildLots(depths: { w: number; d: number }[]): Lot[] {
  const r = rng(7);
  const lots: (Lot & { rad: number })[] = [];
  const tryLot = (s: number, side: number, setback: number, district: Lot["district"], variants: number[]) => {
    const variant = variants[Math.floor(r() * variants.length)]!;
    const { w, d } = depths[variant]!;
    const p = trackPoint(s, side * (setback + d / 2));
    const rad = Math.max(w, d) * 0.5;
    if (clearance(p.x, p.z) < setback + d / 2 - 3) return false;
    for (const l of lots) if (Math.hypot(l.x - p.x, l.z - p.z) < (l.rad + rad) * 0.98) return false;
    lots.push({ x: p.x, z: p.z, ry: p.heading + (side > 0 ? -Math.PI / 2 : Math.PI / 2), s, side, variant, rad, district, color: PASTELS[Math.floor(r() * PASTELS.length)]! });
    return true;
  };
  // Art Deco front along the bay
  for (let s = COAST.from + 24; s < COAST.to - 10; s += 5) tryLot(s, -1, 38, "coast", [0, 1, 2, 3]);
  // Back streets, both sides
  for (let s = COAST.to + 60; s < TRACK_LENGTH - 130; s += 5) {
    tryLot(s, 1, 21, "city", [0, 1, 2, 3, 4, 5]);
    if (s > 1560) tryLot(s, -1, 21, "city", [0, 1, 2, 3, 4]);
  }
  // Taller blocks behind the outer row
  for (let s = 1500; s < TRACK_LENGTH - 200; s += 11) tryLot(s, 1, 58, "city", [5, 6, 7]);
  return lots;
}

export const inRange = (s: number, r: { from: number; to: number }) => deltaS(r.from, s) >= 0 && deltaS(s, r.to) >= 0;
