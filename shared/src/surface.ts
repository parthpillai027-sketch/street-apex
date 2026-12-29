import { OBSTACLES, TRACK, TRACK_LENGTH, deltaS, trackPoint, wrapS } from "./track";

/**
 * The road's real shape, in metres above or below y = 0. The mesh, the wheels and the loose
 * stones all read this one function, so what you see is what the car drives over.
 *
 * Two layers: gentle unevenness on a 1 m lattice, and damage stamped from a few height maps.
 */

/** Lattice: rows along the lap, columns one metre wide from -HALF to +HALF. Beyond that the road is flat. */
export const CELL = TRACK.step / 2;
export const ROWS = TRACK.samples.length * 2;
export const HALF = 11;
export const COLS = HALF * 2;

export type DamageType = "pothole" | "crazing" | "crack" | "patch";
/** Which maps belong to which type */
const LAYERS: Record<DamageType, [first: number, count: number]> = { pothole: [0, 6], crazing: [6, 2], crack: [8, 2], patch: [10, 2] };
export const MAPS = 12;
export const MAP_SIZE = 192;

export interface Damage {
  type: DamageType;
  layer: number;
  s: number;
  lateral: number;
  turn: number;
  /** half extents in metres along the map's own axes */
  hu: number;
  hv: number;
  /** metres that a map value of 1 stands for */
  depth: number;
}

function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash(x: number, y: number, seed: number) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const ease = (t: number) => t * t * (3 - 2 * t);
const step = (a: number, b: number, x: number) => ease(Math.max(0, Math.min(1, (x - a) / (b - a))));
/** Value noise, 0..1. period wraps x, so the lap joins up. */
function noise(x: number, y: number, seed: number, period = 0) {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const u = ease(x - i);
  const v = ease(y - j);
  const at = (a: number, b: number) => hash(period ? ((a % period) + period) % period : a, b, seed);
  const lo = at(i, j) + (at(i + 1, j) - at(i, j)) * u;
  const hi = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * u;
  return lo + (hi - lo) * v;
}
const rough = (x: number, y: number, seed: number) => noise(x, y, seed) * 0.6 + noise(x * 2.1, y * 2.1, seed + 1) * 0.27 + noise(x * 4.3, y * 4.3, seed + 2) * 0.13;

// ---- Height maps. u, v run -1..1; 0 is the road surface, -1 full depth, positive is raised.

function pothole(u: number, v: number, seed: number) {
  const r = Math.hypot(u, v);
  const a = Math.atan2(v, u);
  const ca = Math.cos(a) * 1.5 + 9;
  const sa = Math.sin(a) * 1.5 + 9;
  // Broken outline: big lobes, then chips out of the tar
  const chips = (rough(u * 6 + 20, v * 6 + 20, seed + 3) - 0.5) * 0.2;
  const inner = 0.34 + rough(ca, sa, seed) * 0.3 + chips;
  const outer = inner + 0.03 + noise(ca * 1.7, sa * 1.7, seed + 7) * 0.2;
  // The top course of tar lets go first and leaves a ledge; the hole proper goes through the base.
  const ledge = step(0, 0.035, outer - r) * 0.3;
  const wall = step(0, 0.075, inner - r);
  const rubble = (noise(u * 13 + 5, v * 13 + 5, seed + 9) - 0.5) * 0.1 + (noise(u * 34, v * 34, seed + 10) - 0.5) * 0.12;
  const bowl = 0.78 + 0.22 * step(0, 0.35, inner - r) + rubble;
  let h = -Math.max(ledge * (1 - wall), wall * bowl);
  // Tar squeezed up round the rim
  h += 0.07 * step(0.16, 0.02, r - outer) * step(-0.02, 0.02, r - outer) * noise(ca * 2, sa * 2, seed + 11);
  // Cracks running out from the edge
  for (let k = 0; k < 7; k++) {
    const dir = ((k + hash(k, 1, seed) * 0.8) / 7) * Math.PI * 2;
    const along = u * Math.cos(dir) + v * Math.sin(dir);
    if (along < 0) continue;
    const across = -u * Math.sin(dir) + v * Math.cos(dir) + (noise(along * 7, k * 3.1, seed + 13) - 0.5) * 0.16;
    const reach = 0.7 + hash(k, 2, seed) * 0.28;
    const w = 0.022 * (1 - along / reach);
    if (w > 0) h = Math.min(h, -0.24 * step(w, w * 0.3, Math.abs(across)) * step(reach, reach * 0.7, along));
  }
  return h;
}

/** Crocodile cracking: the surface breaks into plates that sink a little. */
function crazing(u: number, v: number, seed: number) {
  const x = u * 5 + noise(u * 9, v * 9, seed) * 0.5;
  const y = v * 5 + noise(u * 9 + 40, v * 9, seed) * 0.5;
  const i = Math.floor(x);
  const j = Math.floor(y);
  let d1 = 9;
  let d2 = 9;
  let plate = 0;
  for (let a = -1; a <= 1; a++)
    for (let b = -1; b <= 1; b++) {
      const d = Math.hypot(i + a + hash(i + a, j + b, seed) - x, j + b + hash(i + a, j + b, seed + 1) - y);
      if (d < d1) {
        d2 = d1;
        d1 = d;
        plate = hash(i + a, j + b, seed + 2);
      } else if (d < d2) d2 = d;
    }
  const cover = step(0.95, 0.6, Math.hypot(u, v) + (noise(u * 3 + 7, v * 3 + 7, seed + 4) - 0.5) * 0.4);
  return -cover * Math.max(plate * 0.35, step(0.13, 0.03, d2 - d1));
}

/** One long wandering crack with a few branches. */
function crack(u: number, v: number, seed: number) {
  const path = (x: number, k: number) => (noise(x * 2.4 + 10, k, seed) - 0.5) * 0.9 + (noise(x * 9 + 10, k, seed + 1) - 0.5) * 0.2 + (noise(x * 24 + 10, k, seed + 4) - 0.5) * 0.09;
  const w = 0.05 * (0.5 + noise(u * 9 + 10, 3, seed + 2)) * step(0.96, 0.7, Math.abs(u));
  if (w <= 0) return 0;
  let h = step(w, w * 0.35, Math.abs(v - path(u, 0)));
  for (let k = 1; k <= 3; k++) {
    const from = -0.7 + hash(k, 5, seed) * 1.3;
    const t = (u - from) / 0.3;
    if (t < 0 || t > 1) continue;
    const off = path(from, 0) + (hash(k, 6, seed) < 0.5 ? -1 : 1) * t * 0.55 + (noise(t * 6, k, seed + 3) - 0.5) * 0.2;
    h = Math.max(h, step(w * (1 - t) * 0.8 + 1e-4, 0, Math.abs(v - off)) * 0.8);
  }
  return -h || 0;
}

/** A trench filled with too much tar: proud of the road, lumpy, with a rolled edge. */
function patch(u: number, v: number, seed: number) {
  const edge = 0.86 + (noise(u * 6 + 9, v * 6 + 9, seed) - 0.5) * 0.12;
  const d = edge - (Math.abs(u) ** 7 + Math.abs(v) ** 7) ** (1 / 7);
  return step(0, 0.09, d) * (0.62 + rough(u * 3 + 5, v * 3 + 5, seed + 2) * 0.55) + 0.12 * step(0.15, 0.07, d) * step(0.01, 0.07, d);
}

let maps: Float32Array | null = null;
/** All height maps end to end, MAP_SIZE squared each. Built on first use. */
export function damageMaps(): Float32Array {
  if (maps) return maps;
  const out = new Float32Array(MAPS * MAP_SIZE * MAP_SIZE);
  for (const [type, [first, count]] of Object.entries(LAYERS) as [DamageType, [number, number]][]) {
    const f = { pothole, crazing, crack, patch }[type];
    for (let k = 0; k < count; k++)
      for (let j = 0; j < MAP_SIZE; j++)
        for (let i = 0; i < MAP_SIZE; i++) {
          const u = ((i + 0.5) / MAP_SIZE) * 2 - 1;
          const v = ((j + 0.5) / MAP_SIZE) * 2 - 1;
          // Always flush with the road at the rim of the map
          out[((first + k) * MAP_SIZE + j) * MAP_SIZE + i] = f(u, v, (first + k) * 31 + 17) * step(1, 0.93, Math.max(Math.abs(u), Math.abs(v)));
        }
  }
  return (maps = out);
}

function sampleMap(layer: number, u: number, v: number) {
  const m = damageMaps();
  const x = Math.max(0, Math.min(MAP_SIZE - 1.001, ((u + 1) / 2) * MAP_SIZE - 0.5));
  const y = Math.max(0, Math.min(MAP_SIZE - 1.001, ((v + 1) / 2) * MAP_SIZE - 0.5));
  const i = Math.floor(x);
  const j = Math.floor(y);
  const o = (layer * MAP_SIZE + j) * MAP_SIZE + i;
  const lo = m[o]! + (m[o + 1]! - m[o]!) * (x - i);
  const hi = m[o + MAP_SIZE]! + (m[o + MAP_SIZE + 1]! - m[o + MAP_SIZE]!) * (x - i);
  return lo + (hi - lo) * (y - j);
}

// ---- Where the damage is. A lattice cell belongs to at most one piece.

/** Index into DAMAGE for every cell, or -1 */
export const OWNER = new Int16Array(ROWS * COLS).fill(-1);
/** Smooth tarmac under the parked menu car */
const SHOWCASE_S = 560;

function layDamage() {
  const r = random(2607);
  const out: Damage[] = [];
  const plan: [DamageType, number, () => [number, number, number]][] = [
    ["pothole", 26, () => { const h = 1.15 + r() * 0.45; return [h, h * (0.75 + r() * 0.25), 0.125 + r() * 0.045]; }],
    ["pothole", 84, () => { const h = 0.6 + r() * 0.45; return [h, h * (0.7 + r() * 0.3), 0.07 + r() * 0.05]; }],
    ["crazing", 44, () => [1.3 + r() * 1.3, 1 + r(), 0.022 + r() * 0.012]],
    ["patch", 40, () => [1 + r() * 2.2, 0.6 + r() * 0.7, 0.018 + r() * 0.012]],
    ["crack", 60, () => [2 + r() * 2.6, 0.5 + r() * 0.4, 0.024 + r() * 0.014]],
  ];
  for (const [type, count, shape] of plan) {
    const [first, kinds] = LAYERS[type];
    for (let n = 0, tries = 0; n < count && tries < count * 40; tries++) {
      const [hu, hv, depth] = shape();
      const s = r() * TRACK_LENGTH;
      const turn = type === "patch" ? Math.round(r() * 2) * (Math.PI / 2) : r() * Math.PI * 2;
      const c = Math.abs(Math.cos(turn));
      const sn = Math.abs(Math.sin(turn));
      const es = hu * c + hv * sn;
      const el = hu * sn + hv * c;
      const lateral = (r() * 2 - 1) * (9.9 - el);
      const grid = deltaS(0, s);
      if (grid > -55 && grid < 25) continue;
      if (Math.abs(deltaS(SHOWCASE_S, s)) < 4.5 + es) continue;
      if (OBSTACLES.some((o) => Math.abs(deltaS(o.s, s)) < 13 && o.lateral * lateral > 0)) continue;
      const cells: number[] = [];
      for (let i = Math.floor((s - es) / CELL); i <= Math.floor((s + es) / CELL); i++)
        for (let j = Math.floor(lateral - el + HALF); j <= Math.floor(lateral + el + HALF); j++) cells.push((((i % ROWS) + ROWS) % ROWS) * COLS + j);
      if (cells.some((k) => OWNER[k] !== -1)) continue;
      cells.forEach((k) => (OWNER[k] = out.length));
      out.push({ type, layer: first + Math.floor(r() * kinds), s, lateral, turn, hu, hv, depth });
      n++;
    }
  }
  return out;
}
export const DAMAGE: Damage[] = layDamage();

/** Unevenness at the lattice corners, COLS + 1 per row. Never above 12 mm, so paint and skid marks stay on top. */
export const LATTICE = new Float32Array(ROWS * (COLS + 1));
{
  const long = Math.round(TRACK_LENGTH / 7);
  const short = Math.round(TRACK_LENGTH / 2.6);
  for (let i = 0; i < ROWS; i++)
    for (let j = 0; j <= COLS; j++) {
      const l = j - HALF;
      const fade = step(10.6, 9, Math.abs(l));
      const h = (noise((i / ROWS) * long, l / 4.2 + 50, 5, long) - 0.5) * 0.04 + (noise((i / ROWS) * short, l / 2.1 + 50, 6, short) - 0.5) * 0.03;
      LATTICE[i * (COLS + 1) + j] = Math.min(0.012, h - 0.014) * fade;
    }
}

/** Position within a piece of damage's own map, -1..1 */
export function damageUV(d: Damage, s: number, lateral: number): [number, number] {
  const ds = deltaS(d.s, s);
  const dl = lateral - d.lateral;
  const c = Math.cos(d.turn);
  const n = Math.sin(d.turn);
  return [(ds * c + dl * n) / d.hu, (-ds * n + dl * c) / d.hv];
}

/** Height of the road surface in metres at a place on the lap. */
export function roadHeight(s: number, lateral: number): number {
  if (Math.abs(lateral) >= HALF) return 0;
  const f = wrapS(s) / CELL;
  const i = Math.floor(f) % ROWS;
  const u = f - Math.floor(f);
  const j = Math.floor(lateral + HALF);
  const v = lateral + HALF - j;
  const a = i * (COLS + 1) + j;
  const b = ((i + 1) % ROWS) * (COLS + 1) + j;
  const near = LATTICE[a]! + (LATTICE[a + 1]! - LATTICE[a]!) * v;
  const far = LATTICE[b]! + (LATTICE[b + 1]! - LATTICE[b]!) * v;
  let h = near + (far - near) * u;
  const owner = OWNER[i * COLS + j]!;
  if (owner >= 0) {
    const d = DAMAGE[owner]!;
    const [mu, mv] = damageUV(d, s, lateral);
    if (Math.abs(mu) < 1 && Math.abs(mv) < 1) h += sampleMap(d.layer, mu, mv) * d.depth;
  }
  return h;
}

/** World position of a lattice corner. */
export const latticePoint = (row: number, lateral: number) => trackPoint((((row % ROWS) + ROWS) % ROWS) * CELL, lateral);
