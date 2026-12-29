import { OBSTACLES, TRACK, TRACK_LENGTH, trackPoint } from "@apex/shared";
import { rng, type Place } from "../geo";
import { COAST, METRO, clearance, inRange } from "./layout";

/**
 * Where everything beside the road stands, and where the traffic is at any moment.
 * No rendering here, so scripts/check-traffic.ts can prove that no two vehicles ever overlap.
 */

// ---- Ground plan: rectangles that may not overlap

export interface Rect {
  x: number;
  z: number;
  /** forward = (sin, cos) */
  ry: number;
  /** half width, half length */
  hw: number;
  hl: number;
}

/** Separating-axis gap between two rectangles: metres apart, negative when they overlap. */
export function gap(a: Rect, b: Rect) {
  let best = -Infinity;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  for (const r of [a.ry, a.ry + Math.PI / 2, b.ry, b.ry + Math.PI / 2]) {
    const ux = Math.sin(r);
    const uz = Math.cos(r);
    const reach = (q: Rect) => q.hl * Math.abs(Math.sin(q.ry) * ux + Math.cos(q.ry) * uz) + q.hw * Math.abs(Math.cos(q.ry) * ux - Math.sin(q.ry) * uz);
    best = Math.max(best, Math.abs(dx * ux + dz * uz) - reach(a) - reach(b));
  }
  return best;
}

const HASH = 20;
export class Plan {
  private cells = new Map<number, Rect[]>();
  private keys(r: Rect, grow = 0) {
    const e = Math.hypot(r.hw, r.hl) + grow;
    const out: number[] = [];
    for (let i = Math.floor((r.x - e) / HASH); i <= Math.floor((r.x + e) / HASH); i++) for (let j = Math.floor((r.z - e) / HASH); j <= Math.floor((r.z + e) / HASH); j++) out.push(i * 4096 + j);
    return out;
  }
  add(r: Rect) {
    for (const k of this.keys(r)) {
      const c = this.cells.get(k);
      if (c) c.push(r);
      else this.cells.set(k, [r]);
    }
  }
  near(r: Rect, grow = 0) {
    return new Set(this.keys(r, grow).flatMap((k) => this.cells.get(k) ?? []));
  }
  free(r: Rect, margin = 0) {
    const e = Math.hypot(r.hw, r.hl) + margin;
    for (const k of this.keys(r, margin)) for (const o of this.cells.get(k) ?? []) {
      // Circles first: most neighbours are nowhere near
      if ((o.x - r.x) ** 2 + (o.z - r.z) ** 2 > (e + Math.hypot(o.hw, o.hl)) ** 2) continue;
      if (gap(r, o) < margin) return false;
    }
    return true;
  }
  /** Take the ground if nobody has it. */
  claim(r: Rect, margin = 0) {
    if (!this.free(r, margin)) return false;
    this.add(r);
    return true;
  }
}

// ---- Traffic: closed one-way loops round the city blocks

/** Largest footprint of each kind, metres: width, length. The models are checked against these. */
export const SIZE = {
  taxi: [1.8, 4.5], hatch: [1.66, 3.7], auto: [1.42, 2.8], bus: [2.6, 10.6], truck: [2.14, 6], bike: [0.84, 1.95], scooter: [0.76, 1.85], motorbike: [0.84, 2.05],
} as const satisfies Record<string, readonly [number, number]>;
export type VehicleKind = keyof typeof SIZE;

export interface Vehicle {
  kind: VehicleKind;
  /** metres round the loop at time zero, before the wave */
  at: number;
  /** metres left of the lane centre */
  off: number;
  scale: number;
  color: string;
  dirt: number;
  seed: number;
}
export interface Loop {
  /** points one step apart, closed */
  x: Float64Array;
  z: Float64Array;
  step: number;
  length: number;
  speed: number;
  /** stop-and-go wave: waves per lap, depth in metres, radians per second, phase */
  waves: number;
  amp: number;
  omega: number;
  phase: number;
  vehicles: Vehicle[];
}

/** Side streets run between the barrier and the buildings; back lanes run behind them. */
const COAST_ROW = { near: -23.1, far: -26.3, front: 38, back: 57.2 };
const CITY_ROW = { near: 20, far: 23.2, front: 31.5, back: 50.4 };
/** Between the two lanes where they turn. Wider than on the straight: a bus sweeps far more road in a corner */
const TURN = 4;
export const ROWS_OF_STREETS = [
  { side: -1, from: 24, to: 1222, blocks: 3, row: COAST_ROW },
  { side: 1, from: 1490, to: 3420, blocks: 5, row: CITY_ROW },
  { side: -1, from: 1575, to: 3385, blocks: 5, row: CITY_ROW },
] as const;
/** Between the two loops' outer lanes at each cross street */
const VERGE = 1.4;

function closed(points: [number, number][], step: number) {
  const n = points.length;
  const cum = [0];
  for (let i = 0; i < n; i++) cum.push(cum[i]! + Math.hypot(points[(i + 1) % n]![0] - points[i]![0], points[(i + 1) % n]![1] - points[i]![1]));
  const length = cum[n]!;
  const count = Math.round(length / step);
  const x = new Float64Array(count);
  const z = new Float64Array(count);
  let k = 0;
  for (let i = 0; i < count; i++) {
    const u = (i * length) / count;
    while (cum[k + 1]! < u) k++;
    const f = (u - cum[k]!) / (cum[k + 1]! - cum[k]!);
    const a = points[k]!;
    const b = points[(k + 1) % n]!;
    x[i] = a[0] + (b[0] - a[0]) * f;
    z[i] = a[1] + (b[1] - a[1]) * f;
  }
  return { x, z, length, step: length / count };
}

/** A rounded rectangle in road coordinates (s along, lateral across), as world points. */
function ring(s0: number, s1: number, l0: number, l1: number, r: number, reverse: boolean) {
  const out: [number, number][] = [];
  const sg = Math.sign(l1 - l0);
  const put = (s: number, l: number) => {
    const p = trackPoint(s, l);
    out.push([p.x, p.z]);
  };
  const line = (a: [number, number], b: [number, number]) => {
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]));
    for (let i = 0; i < n; i++) put(a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n);
  };
  const bend = (cs: number, cl: number, from: number) => {
    for (let i = 0; i < 12; i++) {
      const a = from + ((i / 12) * Math.PI) / 2;
      put(cs + Math.cos(a) * r, cl + sg * Math.sin(a) * r);
    }
  };
  line([s0 + r, l0], [s1 - r, l0]);
  bend(s1 - r, l0 + sg * r, -Math.PI / 2);
  line([s1, l0 + sg * r], [s1, l1 - sg * r]);
  bend(s1 - r, l1 - sg * r, 0);
  line([s1 - r, l1], [s0 + r, l1]);
  bend(s0 + r, l1 - sg * r, Math.PI / 2);
  line([s0, l1 - sg * r], [s0, l0 + sg * r]);
  bend(s0 + r, l0 + sg * r, Math.PI);
  return reverse ? out.reverse() : out;
}

const CAR_COLOURS = ["#e9e7e1", "#d9d9da", "#a7abb0", "#4a4d52", "#23252a", "#8f1f22", "#22406e", "#b9a67e", "#6d2f2f", "#2f5a4c", "#c8c3b4"];
const TRUCK_COLOURS = ["#d9742a", "#2f6fa8", "#e0b02e", "#3d8a57", "#b8402f"];
const SHIRTS = ["#e0483c", "#f3c53a", "#3aa0a8", "#e9e2d4", "#c65aa0", "#4a68b8", "#f08a4b", "#6bb36b", "#8a8f98", "#f4f1ea", "#30343c", "#a8542f"];
type R = () => number;
export const pick = <T,>(r: R, list: readonly T[]) => list[Math.floor(r() * list.length)]!;
export const between = (r: R, a: number, b: number) => a + r() * (b - a);
/** Mostly a little dirty, a few filthy, a few just washed */
const grime = (r: R) => 0.12 + r() ** 1.6 * 0.88;
export function paintFor(kind: VehicleKind, r: R) {
  if (kind === "taxi") return pick(r, ["#ffffff", "#fff3df", "#f1e6d2", "#e8dcc4"]);
  if (kind === "auto") return pick(r, ["#ffffff", "#f4ecd8", "#e4e4da"]);
  if (kind === "bus") return pick(r, ["#ffffff", "#f3e4e0", "#e6d3cd"]);
  if (kind === "truck") return pick(r, TRUCK_COLOURS);
  if (kind === "bike") return pick(r, SHIRTS);
  return pick(r, CAR_COLOURS);
}

/** Bumper to bumper at the tightest point of a wave, before curves */
const CLEAR = 1.6;
function fillLoop(path: ReturnType<typeof closed>, r: R, heavy: boolean): Loop {
  const waves = Math.max(1, Math.round(path.length / 330));
  const k = (2 * Math.PI * waves) / path.length;
  const squeeze = 0.36;
  const speed = between(r, 7, 9.5);
  const vehicles: Vehicle[] = [];
  let u = 0;
  let last: number | null = null;
  let first = 0;
  for (;;) {
    const d = r();
    const kind: VehicleKind = heavy
      ? d < 0.26 ? "taxi" : d < 0.46 ? "auto" : d < 0.64 ? "hatch" : d < 0.78 ? "bike" : d < 0.88 ? "truck" : "bus"
      : d < 0.3 ? "taxi" : d < 0.55 ? "auto" : d < 0.76 ? "hatch" : "bike";
    const scale = between(r, 0.95, 1);
    const half = SIZE[kind][1] / 2;
    const need = (a: number) => (a + CLEAR) / (1 - squeeze);
    if (last === null) first = half;
    else u += need(last + half) + r() ** 2 * 11;
    if (u + need(half + first) > path.length) break;
    vehicles.push({ kind, at: u, off: kind === "bike" ? between(r, -0.45, 0.45) : between(r, -0.08, 0.08), scale, color: paintFor(kind, r), dirt: grime(r), seed: r() });
    last = half;
  }
  // The wave never runs faster than the traffic, so nobody rolls backwards
  return { ...path, speed, waves, amp: squeeze / k, omega: (speed / (squeeze / k)) * 0.94, phase: r() * 6.28, vehicles };
}

const mod = (a: number, n: number) => ((a % n) + n) % n;
/** Distance round the loop. d(result)/d(at) stays above 1 - squeeze, so vehicles can never pass or touch. */
export const along = (l: Loop, v: Vehicle, t: number) => {
  const phase = ((2 * Math.PI * l.waves) / l.length) * v.at - l.omega * t + l.phase;
  return mod(v.at + l.speed * t + l.amp * Math.sin(phase), l.length);
};

export interface Pose {
  x: number;
  z: number;
  ry: number;
}
/** Stands a vehicle on its two axles, so long ones cut the corner as they should. */
export function poseAt(l: Loop, u: number, kind: VehicleKind, off: number, out: Pose): Pose {
  const n = l.x.length;
  const half = SIZE[kind][1] * 0.29;
  let ax = 0, az = 0, bx = 0, bz = 0;
  for (const e of [half, -half]) {
    const f = mod(u + e, l.length) / l.step;
    const i = Math.floor(f) % n;
    const j = (i + 1) % n;
    const w = f - Math.floor(f);
    const x = l.x[i]! + (l.x[j]! - l.x[i]!) * w;
    const z = l.z[i]! + (l.z[j]! - l.z[i]!) * w;
    if (e > 0) (ax = x), (az = z);
    else (bx = x), (bz = z);
  }
  const d = Math.hypot(ax - bx, az - bz);
  const sin = (ax - bx) / d;
  const cos = (az - bz) / d;
  out.x = (ax + bx) / 2 + cos * off;
  out.z = (az + bz) / 2 - sin * off;
  out.ry = Math.atan2(sin, cos);
  return out;
}

export const footprint = (kind: VehicleKind, p: Pose, scale = 1): Rect => ({ x: p.x, z: p.z, ry: p.ry, hw: (SIZE[kind][0] / 2) * scale, hl: (SIZE[kind][1] / 2) * scale });

export interface Block {
  side: number;
  from: number;
  to: number;
  row: { near: number; far: number; front: number; back: number };
}
export const BLOCKS: Block[] = ROWS_OF_STREETS.flatMap(({ side, from, to, blocks, row }) => {
  const len = (to - from + VERGE + 2 * 1.7) / blocks;
  return Array.from({ length: blocks }, (_, i) => ({ side, from: from + i * len, to: from + (i + 1) * len - VERGE - 2 * 1.7, row }));
});

export const LOOPS: Loop[] = BLOCKS.flatMap((b, i) => {
  const r = rng(900 + i);
  const [near, far, back] = [Math.abs(b.row.near), Math.abs(b.row.far), b.row.back];
  const outer = closed(ring(b.from, b.to, b.side * near, b.side * (back + TURN), 15, b.side < 0), 1);
  const inner = closed(ring(b.from + TURN, b.to - TURN, b.side * far, b.side * back, 11, b.side > 0), 1);
  // Buses and trucks only take the wider loop
  return [fillLoop(outer, r, true), fillLoop(inner, r, false)];
});

// ---- Buildings

export interface Kind {
  w: number;
  d: number;
  floors: number;
  radius: number;
  style: "deco" | "corner" | "chawl" | "tower" | "old";
}
export const KINDS: Kind[] = [
  { w: 25.6, d: 16, floors: 6, radius: 5, style: "deco" },
  { w: 19.2, d: 16, floors: 7, radius: 6.4, style: "corner" },
  { w: 32, d: 16, floors: 5, radius: 3.5, style: "deco" },
  { w: 22.4, d: 16, floors: 6, radius: 0, style: "deco" },
  { w: 28.8, d: 12.8, floors: 4, radius: 0, style: "chawl" },
  { w: 22.4, d: 16, floors: 11, radius: 3, style: "tower" },
  { w: 25.6, d: 19.2, floors: 19, radius: 0, style: "tower" },
  { w: 19.2, d: 19.2, floors: 27, radius: 5, style: "tower" },
  { w: 16, d: 12.8, floors: 3, radius: 0, style: "old" },
  { w: 12.8, d: 12.8, floors: 4, radius: 0, style: "old" },
  { w: 9.6, d: 12.8, floors: 2, radius: 0, style: "old" },
];
/** how far balconies and awnings reach past the footprint, front only */
const PASTELS = ["#f1dfc0", "#e9c9a6", "#f3d8c7", "#cfe0d2", "#f2e6a9", "#e7b9a6", "#d9d3e6", "#f0efe4", "#bcd8d8", "#d8c7a4", "#c9b28e", "#e2a98a", "#a9c4b4", "#e8d28c"];

export interface Lot extends Place {
  variant: number;
  s: number;
  side: number;
}
export interface Parked extends Place {
  kind: VehicleKind;
}
export type PropKind =
  | "chai" | "vadapav" | "fruit" | "tarp" | "pole" | "peepal" | "rain" | "man" | "woman" | "cow" | "crates" | "bin" | "tank" | "board" | "blade" | "wire";

function layStreet() {
  const plan = new Plan();
  const r = rng(4242);
  const onRoad = (s: number, lateral: number, turn = 0) => {
    const p = trackPoint(s, lateral);
    return { x: p.x, z: p.z, ry: p.heading + turn };
  };
  const props = Object.fromEntries((["chai", "vadapav", "fruit", "tarp", "pole", "peepal", "rain", "man", "woman", "cow", "crates", "bin", "tank", "board", "blade", "wire"] as const).map((k) => [k, [] as Place[]])) as Record<PropKind, Place[]>;
  const parked: Parked[] = [];
  const lots: Lot[] = [];

  // The race track itself, barriers included, belongs to the racers
  for (let i = 0; i < TRACK.samples.length; i += 3) {
    const p = TRACK.samples[i]!;
    plan.add({ x: p.x, z: p.z, ry: Math.atan2(p.tx, p.tz), hw: 13.8, hl: 3.6 });
  }
  for (const l of LOOPS) for (let i = 0; i < l.x.length; i += 4) {
    const j = (i + 4) % l.x.length;
    const m = (i + 2) % l.x.length;
    const bend = Math.hypot(l.x[m]! * 2 - l.x[i]! - l.x[j]!, l.z[m]! * 2 - l.z[i]! - l.z[j]!);
    // Wide enough for a bus swinging round a corner
    plan.add({ x: (l.x[i]! + l.x[j]!) / 2, z: (l.z[i]! + l.z[j]!) / 2, ry: Math.atan2(l.x[j]! - l.x[i]!, l.z[j]! - l.z[i]!), hw: bend > 0.05 ? 2.75 : 1.5, hl: 2.3 });
  }
  // Street furniture that stands there already
  const fixed = (s: number, lateral: number, hw: number, hl: number, turn = 0) => plan.add({ ...onRoad(s, lateral, turn), hw, hl });
  for (let s = 14; s < TRACK_LENGTH; s += 30) {
    if (inRange(s, METRO)) continue;
    fixed(s, 14.6, 0.35, 0.35);
    fixed(s + 15, inRange(s, COAST) ? -17 : -14.6, 0.35, 0.35);
  }
  for (let s = METRO.from; s <= METRO.to; s += 40) for (const l of [16.4, -16.4]) fixed(s, l, 1.3, 1.3);
  for (const [s, l] of SHELTERS) fixed(s, l, 1.2, 3.6);
  for (const [s, l] of HOARDINGS) for (const e of [-4, 4]) {
    const b = onRoad(s, l, Math.PI + Math.sign(l) * 0.35);
    plan.add({ x: b.x + Math.cos(b.ry) * e, z: b.z - Math.sin(b.ry) * e, ry: b.ry, hw: 0.3, hl: 0.3 });
  }
  for (const p of palmPlaces()) plan.add({ x: p.x, z: p.z, ry: 0, hw: 0.4, hl: 0.4 });

  // Buildings: shoulder to shoulder, picking whichever type still fits
  const build = (from: number, to: number, side: number, front: number, variants: number[], step = 1.6) => {
    for (let s = from; s < to; s += step) {
      const start = Math.floor(r() * variants.length);
      for (let i = 0; i < variants.length; i++) {
        const variant = variants[(start + i) % variants.length]!;
        const { w, d } = KINDS[variant]!;
        // s is where the building starts, so wide ones get the same chance as narrow ones
        const p = onRoad(s + w / 2, side * (front + d / 2), side > 0 ? -Math.PI / 2 : Math.PI / 2);
        if (!plan.claim({ ...p, hw: w / 2 + 0.06, hl: d / 2 })) continue;
        lots.push({ ...p, variant, s, side, color: pick(r, PASTELS), scale: [1, between(r, 0.94, 1.08), 1], dirt: grime(r) });
        break;
      }
    }
  };
  const street = [0, 1, 2, 3, 4, 8, 9, 8, 9, 10];
  const gaps = [9, 10];
  build(COAST.from, COAST.to + 40, -1, COAST_ROW.front, [0, 1, 2, 3, 0, 1, 2, 3, 8, 9]);
  build(COAST.from, COAST.to + 40, -1, COAST_ROW.front, gaps);
  for (const side of [1, -1]) {
    const to = side > 0 ? TRACK_LENGTH - 130 : TRACK_LENGTH - 40;
    build(side > 0 ? 1470 : 1270, to, side, CITY_ROW.front, side > 0 ? [...street, 5] : street);
    build(side > 0 ? 1470 : 1270, to, side, CITY_ROW.front, gaps);
  }
  build(1500, TRACK_LENGTH - 200, 1, 58, [5, 6, 7, 5], 4);
  build(1500, TRACK_LENGTH - 200, 1, 58, [4, 8, 9]);
  build(COAST.from, COAST.to, -1, 64.8, [4, 5, 8, 9]);
  build(1600, 3360, -1, 58, [4, 8, 9]);

  // Boards over every shop, blades sticking out above, tanks on the roofs
  for (const l of lots) {
    const k = KINDS[l.variant]!;
    const sin = Math.sin(l.ry!);
    const cos = Math.cos(l.ry!);
    const local = (x: number, z: number) => ({ x: l.x + cos * x + sin * z, z: l.z - sin * x + cos * z });
    if (Math.abs(clearance(l.x, l.z) - k.d / 2) < 45) {
      const edge = Math.max(k.radius, 0.4);
      for (let x = -k.w / 2 + edge + 2; x < k.w / 2 - edge - 1.4; x += 4.2) {
        if (r() < 0.12) continue;
        const wide = between(r, 0.78, 1.02);
        props.board.push({ ...local(x + between(r, -0.15, 0.15), k.d / 2 + 1.2), y: 4.62 + between(r, -0.08, 0.16), ry: l.ry! + between(r, -0.02, 0.02), scale: [wide, between(r, 0.8, 1.15), 1], color: pick(r, FADED), dirt: grime(r), seed: r() });
      }
      if (r() < 0.75) {
        const x = (r() < 0.5 ? -1 : 1) * (k.w / 2 - edge - 0.5);
        props.blade.push({ ...local(x, k.d / 2 + 1.75), y: between(r, 6.6, 10), ry: l.ry! + Math.PI / 2, scale: between(r, 0.8, 1.3), color: pick(r, FADED), dirt: grime(r), seed: r() });
      }
    }
    if (k.style !== "tower" && k.style !== "old") for (let i = 0; i < 3; i++) if (r() < 0.7) {
      const top = (4.2 + k.floors * 3.4) * (l.scale as number[])[1]!;
      props.tank.push({ ...local(between(r, -0.42, 0.42) * k.w * 0.8, -k.d * between(r, 0.12, 0.36)), y: top - 0.1, ry: r() * 6, scale: between(r, 0.8, 1.35), color: pick(r, ["#ffffff", "#ffffff", "#d8d2c4", "#5f7fb0"]), dirt: grime(r), seed: r() });
    }
  }

  const vary = (color: string) => ({ color, dirt: grime(r), seed: r() });
  const prop = (kind: PropKind, s: number, lateral: number, hw: number, hl: number, turn: number, color: string, lo = 0.9, hi = 1.12, y = 0) => {
    const scale = between(r, lo, hi);
    const p = onRoad(s, lateral, turn);
    if (!plan.claim({ ...p, hw: hw * scale, hl: hl * scale }, 0.12)) return false;
    props[kind].push({ ...p, y, scale, ...vary(color) });
    return true;
  };
  const park = (kind: VehicleKind, s: number, lateral: number, turn: number) => {
    const scale = between(r, 0.95, 1);
    const p = onRoad(s, lateral, turn);
    if (!plan.claim(footprint(kind, p, scale), 0.14)) return false;
    parked.push({ ...p, kind, scale, ...vary(paintFor(kind, r)) });
    return true;
  };

  for (const o of OBSTACLES) parked.push({ x: o.x, z: o.z, ry: o.heading, kind: "taxi", scale: 1, color: "#ffffff", dirt: 0.5, seed: 0.3 });

  /** One side of one street: poles and wires, trees, a parked row, stalls, then people in what is left. */
  const dress = (from: number, to: number, side: number, kerb: number, foot: number, front: number) => {
    const inward = side > 0 ? -Math.PI / 2 : Math.PI / 2;
    const walk = 0.16;
    let prev: Place | null = null;
    for (let s = from + 4; s < to; s += 27) {
      const lat = side * (foot + 0.55);
      if (!prop("pole", s, lat, 0.25, 0.25, inward, pick(r, ["#ffffff", "#d9d2c6", "#b9b6b0"]), 1, 1)) {
        prev = null;
        continue;
      }
      const here = props.pole[props.pole.length - 1]!;
      if (prev) span(prev, here);
      // And one across to a building
      if (r() < 0.8) span(here, { ...onRoad(s + between(r, -9, 9), side * (front + 0.2)), y: 0 });
      prev = here;
    }
    for (let s = from + 11; s < to; s += between(r, 11, 24)) prop(r() < 0.55 ? "peepal" : "rain", s, side * (foot + between(r, 0.9, 1.3)), 0.6, 0.6, r() * 6.28, pick(r, ["#ffffff", "#e3f0c8", "#cfe0b0", "#f3efc0"]), 0.62, 1.12);
    // Parked along the kerb: rows of two-wheelers nose in, cars end to end
    for (let s = from + 3; s < to;) {
      if (r() < 0.5) {
        const n = 4 + Math.floor(r() * 12);
        const slant = inward + between(r, -0.35, 0.35);
        for (let i = 0; i < n && s < to; i++) {
          park(r() < 0.6 ? "scooter" : "motorbike", s, side * (kerb + between(r, 0.95, 1.12)), slant + between(r, -0.07, 0.07) + (r() < 0.07 ? Math.PI : 0));
          s += between(r, 0.92, 1.12) / Math.cos(slant - inward);
        }
        s += 1.4;
      } else {
        const kind = pick(r, ["taxi", "hatch", "auto", "hatch", "taxi", "auto", "truck"] as const);
        const l = SIZE[kind][1];
        park(kind, s + l / 2, side * (kerb + 1.08), (r() < 0.85 ? (side > 0 ? 0 : Math.PI) : side > 0 ? Math.PI : 0) + between(r, -0.03, 0.03));
        s += l + between(r, 0.6, 2.6);
      }
    }
    for (let s = from + 6; s < to; s += between(r, 5, 13)) {
      const kind = pick(r, ["chai", "vadapav", "fruit", "tarp"] as const);
      prop(kind, s, side * between(r, foot + 1.5, front - 2.6), 1.15, 0.95, inward + between(r, -0.1, 0.1) + (r() < 0.3 ? Math.PI : 0), pick(r, SHIRTS), 0.88, 1.12, walk);
    }
    for (let s = from + 5; s < to; s += between(r, 5, 16)) {
      const k = r();
      prop(k < 0.55 ? "crates" : "bin", s, side * (front - between(r, 1, 1.9)), 0.6, 0.5, r() * 6.28, pick(r, ["#ffffff", "#e6cfa8", "#c9d8e0", "#d8a878"]), 0.75, 1.2, walk);
    }
    for (let s = from + 40; s < to; s += between(r, 60, 170)) prop("cow", s, side * between(r, foot + 1.2, front - 1.4), 0.45, 1.15, r() * 6.28, pick(r, ["#ffffff", "#e8dcc8", "#b08a62", "#6d5038"]), 0.88, 1.06, walk);
    for (let s = from + 2; s < to; s += between(r, 0.6, 3.4)) prop(r() < 0.6 ? "man" : "woman", s, side * between(r, foot + 0.4, front - 0.8), 0.26, 0.26, r() < 0.7 ? between(r, -0.4, 0.4) + (r() < 0.5 ? Math.PI : 0) : r() * 6.28, pick(r, SHIRTS), 0.88, 1.08, walk);
  };
  const span = (a: Place, b: Place) => {
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    if (d < 3 || d > 60) return;
    props.wire.push({ x: a.x, y: 0, z: a.z, ry: Math.atan2(b.x - a.x, b.z - a.z), scale: [1, 1, d], seed: r() });
  };
  dress(COAST.from + 10, COAST.to + 40, -1, 29.2, 32.2, COAST_ROW.front);
  dress(1470, TRACK_LENGTH - 130, 1, 25, 27.3, CITY_ROW.front);
  dress(1300, TRACK_LENGTH - 60, -1, 25, 27.3, CITY_ROW.front);

  // The strip by the barrier: people watching, trees, more poles with wires right over the track
  for (const side of [1, -1]) for (let s = side > 0 ? 1470 : 1310; s < TRACK_LENGTH - 60;) {
    const kind = pick(r, ["taxi", "auto", "hatch", "hatch", "taxi", "auto"] as const);
    const l = SIZE[kind][1];
    if (r() < 0.8) park(kind, s + l / 2, side * between(r, 17, 17.12), (side > 0 ? Math.PI : 0) + between(r, -0.02, 0.02));
    s += l + between(r, 0.7, 7);
  }
  for (let s = 1480; s < TRACK_LENGTH - 60; s += between(r, 1.5, 6)) for (const side of [1, -1]) if (r() < 0.6) prop(r() < 0.65 ? "man" : "woman", s + r(), side * between(r, 14.3, 17.4), 0.26, 0.26, (side > 0 ? -1 : 1) * (Math.PI / 2) + between(r, -0.9, 0.9), pick(r, SHIRTS), 0.88, 1.08);
  for (let s = 1520; s < TRACK_LENGTH - 60; s += between(r, 26, 44)) {
    if (s > METRO.from - 40 && s < METRO.to + 40) continue;
    const a = prop("pole", s, 17, 0.25, 0.25, -Math.PI / 2, "#d9d2c6", 1, 1) && props.pole[props.pole.length - 1]!;
    const b = prop("pole", s + between(r, -4, 4), -17, 0.25, 0.25, Math.PI / 2, "#d9d2c6", 1, 1) && props.pole[props.pole.length - 1]!;
    if (a && b) span(a, b);
    if (a) span(a, { ...onRoad(s + between(r, -7, 7), CITY_ROW.front + 0.2) });
    if (b) span(b, { ...onRoad(s + between(r, -7, 7), -CITY_ROW.front - 0.2) });
  }
  // The promenade: families, snack carts, and a row sitting on the sea wall
  for (let s = 20; s < COAST.to + 60; s += between(r, 1.6, 6)) {
    if (r() < 0.35) prop(r() < 0.6 ? "man" : "woman", s, 22.95, 0.26, 0.26, r() * 6.28, pick(r, SHIRTS), 0.88, 1.08, 0.72);
    prop(r() < 0.55 ? "man" : "woman", s, between(r, 15.2, 21.6), 0.26, 0.26, r() < 0.7 ? between(r, -0.3, 0.3) + (r() < 0.5 ? Math.PI : 0) : r() * 6.28, pick(r, SHIRTS), 0.88, 1.08, walkY);
  }
  for (let s = 45; s < COAST.to + 40; s += between(r, 24, 60)) prop(pick(r, ["vadapav", "fruit", "chai"] as const), s, between(r, 18.4, 20.6), 1.15, 0.95, -Math.PI / 2, pick(r, SHIRTS), 0.88, 1.1, walkY);

  return { plan, props, parked, lots, blocks: farBlocks(plan, r) };
}
const walkY = 0.16;
const FADED = ["#ffffff", "#f4ead6", "#e2e6e6", "#f3d9c4", "#d8d2c2"];

/** [s, lateral] of bus shelters and hoardings, drawn in Props */
export const SHELTERS: [number, number][] = [[170, -15.6], [520, -15.6], [880, -15.6], [1110, -15.6], [2320, 16], [2660, 16], [3080, 16]];
export const HOARDINGS: [number, number][] = [[300, -36], [700, -36], [1040, -36], [1600, 21.9], [2290, 21.9], [2560, -21.9], [2960, 21.9], [3330, 21.9]];

export function palmPlaces(): Place[] {
  const r = rng(17);
  const out: Place[] = [];
  for (let s = COAST.from + 6; s < COAST.to; s += 15) out.push({ ...trackPlace(s + r() * 3, -17 + r() - 0.5), ry: r() * 6.28, scale: 0.86 + r() * 0.34 });
  for (let s = COAST.to + 30; s < TRACK_LENGTH; s += 26) {
    if (inRange(s, METRO)) continue;
    const side = r() < 0.5 ? 1 : -1;
    out.push({ ...trackPlace(s, side * (15.9 + r() * 1.2)), ry: r() * 6.28, scale: 0.75 + r() * 0.35 });
  }
  return out;
}
const trackPlace = (s: number, lateral: number) => {
  const p = trackPoint(s, lateral);
  return { x: p.x, z: p.z };
};

/** Coastline in [x, z]: everything inside is land. */
export function coastline(): [number, number][] {
  const pts: [number, number][] = [];
  for (let s = TRACK_LENGTH - 60; s < TRACK_LENGTH + 1450; s += 8) {
    const p = trackPoint(s, 24.5);
    pts.push([p.x, p.z]);
  }
  return [...pts, [-240, -860], [-520, -800], [-820, -700], [-1080, -540], [-1230, -470], [-1330, -560], [-1300, -1900], [2300, -1900], [2300, 1900], [-420, 1900], [-330, 1040], [-210, 760], [-120, 690]];
}
function inside(poly: [number, number][], x: number, z: number) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, az] = poly[i]!;
    const [bx, bz] = poly[j]!;
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) hit = !hit;
  }
  return hit;
}

/** Everything behind the streets, out to the horizon: packed low blocks, rising with distance. */
function farBlocks(plan: Plan, r: R): Place[] {
  const land = coastline();
  const out: Place[] = [];
  const [near, far] = [17, 34];
  for (let gx = -500; gx < 1500; gx += near) for (let gz = -1250; gz < 1450; gz += near) {
    const d = clearance(gx, gz);
    // Bigger, sparser blocks further off
    if (d > 260 && (Math.floor(gx / near) % 2 || Math.floor(gz / near) % 2)) continue;
    const cell = d > 260 ? far : near;
    const w = cell * between(r, 0.6, 0.86);
    const l = cell * between(r, 0.6, 0.86);
    const p = { x: gx + between(r, -1.2, 1.2), z: gz + between(r, -1.2, 1.2), ry: between(r, -0.12, 0.12) };
    if (d < 30 || !inside(land, p.x, p.z) || !inside(land, p.x - 22, p.z) || r() < 0.06) continue;
    if (!plan.claim({ ...p, hw: w / 2, hl: l / 2 })) continue;
    const h = d > 260 ? between(r, 12, 34) + (r() < 0.1 ? between(r, 20, 70) : 0) : between(r, 8, 23);
    out.push({ ...p, scale: [w, h, l], color: pick(r, PASTELS), dirt: grime(r) });
  }
  return out;
}

let street: ReturnType<typeof layStreet> | null = null;
/** Built once, on first use. */
export const getStreet = () => (street ??= layStreet());
