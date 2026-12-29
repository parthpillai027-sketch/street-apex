import { TRACK, deltaS, trackPoint } from "@apex/shared";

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

export const inRange = (s: number, r: { from: number; to: number }) => deltaS(r.from, s) >= 0 && deltaS(s, r.to) >= 0;
