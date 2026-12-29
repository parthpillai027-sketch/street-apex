/**
 * Marine Drive Circuit. North is -z, east is +x, the Arabian Sea is to the west.
 * Lap direction: north along the bay with the sea on the left, right at
 * Chowpatty, then south through the back streets to the Nariman Point hairpin.
 *
 * The centreline is a closed centripetal Catmull-Rom resampled to equal arc length.
 * "lateral" is signed distance from the centreline, positive to the driver's left.
 */
export const TRACK_ID = "marine-drive";
export const TRACK_NAME = "Marine Drive Circuit";

export const ROAD_HALF = 11;
export const WALL_AT = 13.2;
export const CAR_HALF_WIDTH = 1.05;
export const LATERAL_LIMIT = WALL_AT - CAR_HALF_WIDTH;

const CONTROL: [number, number][] = [
  [-20, 560], [58, 440], [118, 300], [152, 140], [158, -20], [138, -180], [92, -330], [22, -460], [-66, -570],
  [-128, -650], [-128, -722], [-66, -768], [30, -752], [150, -694], [246, -604], [300, -490],
  [306, -370], [272, -270], [276, -170], [322, -70], [338, 60], [330, 190], [288, 300], [282, 390],
  [312, 480], [300, 580], [232, 658], [128, 696], [22, 700], [-44, 668], [-54, 614],
];

export interface TrackSample {
  x: number;
  z: number;
  /** unit tangent */
  tx: number;
  tz: number;
  /** signed curvature 1/m, positive = turning left */
  k: number;
}

export interface Track {
  samples: TrackSample[];
  length: number;
  step: number;
}

function catmull(p0: number[], p1: number[], p2: number[], p3: number[], u: number): [number, number] {
  const d = (a: number[], b: number[]) => Math.sqrt(Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!));
  const t0 = 0;
  const t1 = t0 + d(p0, p1);
  const t2 = t1 + d(p1, p2);
  const t3 = t2 + d(p2, p3);
  const t = t1 + (t2 - t1) * u;
  const out: [number, number] = [0, 0];
  for (const i of [0, 1] as const) {
    const a1 = ((t1 - t) * p0[i]! + (t - t0) * p1[i]!) / (t1 - t0);
    const a2 = ((t2 - t) * p1[i]! + (t - t1) * p2[i]!) / (t2 - t1);
    const a3 = ((t3 - t) * p2[i]! + (t - t2) * p3[i]!) / (t3 - t2);
    const b1 = ((t2 - t) * a1 + (t - t0) * a2) / (t2 - t0);
    const b2 = ((t3 - t) * a2 + (t - t1) * a3) / (t3 - t1);
    out[i] = ((t2 - t) * b1 + (t - t1) * b2) / (t2 - t1);
  }
  return out;
}

function buildTrack(control: [number, number][], targetStep: number): Track {
  const n = control.length;
  const dense: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const p = (o: number) => control[(i + o + n) % n]!;
    for (let j = 0; j < 80; j++) dense.push(catmull(p(-1), p(0), p(1), p(2), j / 80));
  }
  const cum = [0];
  for (let i = 1; i <= dense.length; i++) {
    const a = dense[i - 1]!;
    const b = dense[i % dense.length]!;
    cum.push(cum[i - 1]! + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const length = cum[cum.length - 1]!;
  const count = Math.round(length / targetStep);
  const step = length / count;
  let pts: [number, number][] = [];
  let k = 0;
  for (let i = 0; i < count; i++) {
    const s = i * step;
    while (cum[k + 1]! < s) k++;
    const f = (s - cum[k]!) / (cum[k + 1]! - cum[k]!);
    const a = dense[k]!;
    const b = dense[(k + 1) % dense.length]!;
    pts.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
  }
  // Light smoothing irons out curvature steps at the control points.
  for (let pass = 0; pass < 40; pass++) {
    pts = pts.map((p, i) => {
      const a = pts[(i - 1 + count) % count]!;
      const b = pts[(i + 1) % count]!;
      return [p[0] * 0.5 + (a[0] + b[0]) * 0.25, p[1] * 0.5 + (a[1] + b[1]) * 0.25];
    });
  }
  const samples: TrackSample[] = pts.map((p, i) => {
    const a = pts[(i - 1 + count) % count]!;
    const b = pts[(i + 1) % count]!;
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const l = Math.hypot(dx, dz);
    return { x: p[0], z: p[1], tx: dx / l, tz: dz / l, k: 0 };
  });
  for (let i = 0; i < count; i++) {
    const a = samples[(i - 2 + count) % count]!;
    const b = samples[(i + 2) % count]!;
    let dh = Math.atan2(b.tx, b.tz) - Math.atan2(a.tx, a.tz);
    if (dh > Math.PI) dh -= 2 * Math.PI;
    if (dh < -Math.PI) dh += 2 * Math.PI;
    samples[i]!.k = dh / (4 * step);
  }
  return { samples, length, step };
}

export const TRACK = buildTrack(CONTROL, 2);
export const TRACK_LENGTH = TRACK.length;

export const wrapS = (s: number) => ((s % TRACK_LENGTH) + TRACK_LENGTH) % TRACK_LENGTH;

/** Shortest signed distance along the loop from a to b. */
export function deltaS(a: number, b: number): number {
  let d = (b - a) % TRACK_LENGTH;
  if (d > TRACK_LENGTH / 2) d -= TRACK_LENGTH;
  if (d < -TRACK_LENGTH / 2) d += TRACK_LENGTH;
  return d;
}

export interface TrackPoint {
  x: number;
  z: number;
  /** yaw such that forward = (sin h, cos h) */
  heading: number;
  tx: number;
  tz: number;
  k: number;
}

/** World position at arc length s, offset to the driver's left by lateral. */
export function trackPoint(s: number, lateral = 0): TrackPoint {
  const n = TRACK.samples.length;
  const f = wrapS(s) / TRACK.step;
  const i = Math.floor(f) % n;
  const u = f - Math.floor(f);
  const a = TRACK.samples[i]!;
  const b = TRACK.samples[(i + 1) % n]!;
  let tx = a.tx + (b.tx - a.tx) * u;
  let tz = a.tz + (b.tz - a.tz) * u;
  const l = Math.hypot(tx, tz);
  tx /= l;
  tz /= l;
  return {
    x: a.x + (b.x - a.x) * u + tz * lateral,
    z: a.z + (b.z - a.z) * u - tx * lateral,
    heading: Math.atan2(tx, tz),
    tx,
    tz,
    k: a.k + (b.k - a.k) * u,
  };
}

export interface Projection {
  index: number;
  s: number;
  lateral: number;
  tx: number;
  tz: number;
}

/**
 * Nearest point on the centreline. With a hint only nearby samples are searched,
 * which is both cheap and prevents snapping to a parallel stretch of road.
 */
export function projectToTrack(x: number, z: number, hint = -1): Projection {
  const S = TRACK.samples;
  const n = S.length;
  let best = 0;
  let bestD = Infinity;
  const from = hint < 0 ? 0 : hint - 14;
  const to = hint < 0 ? n - 1 : hint + 14;
  for (let j = from; j <= to; j++) {
    const i = (j + n) % n;
    const p = S[i]!;
    const d = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  const p = S[best]!;
  const dx = x - p.x;
  const dz = z - p.z;
  const along = dx * p.tx + dz * p.tz;
  const q = trackPoint(best * TRACK.step + along);
  return { index: best, s: wrapS(best * TRACK.step + along), lateral: (x - q.x) * q.tz - (z - q.z) * q.tx, tx: q.tx, tz: q.tz };
}

/** Grid slots sit behind the line, staggered two by two. */
export const GRID_SLOTS = 4;
export function gridSlot(i: number) {
  const s = -(12 + i * 9);
  const lateral = i % 2 === 0 ? 3.6 : -3.6;
  return { ...trackPoint(s, lateral), s, lateral };
}

/** Kaali-peelis abandoned on the road edge. Solid. */
export interface Obstacle {
  s: number;
  lateral: number;
  x: number;
  z: number;
  heading: number;
}
const TAXIS: [number, number, number][] = [
  [0.105, -10.4, 0.1], [0.112, -10.6, -0.06], [0.3, -10.3, 0.12],
  [0.52, 10.4, 0.08], [0.6, -10.5, -0.12], [0.607, -10.3, 0.05], [0.735, 10.5, 0.1], [0.86, -10.5, -0.08],
];
export const OBSTACLES: Obstacle[] = TAXIS.map(([f, lateral, yaw]) => {
  const s = f * TRACK_LENGTH;
  const p = trackPoint(s, lateral);
  return { s, lateral, x: p.x, z: p.z, heading: p.heading + yaw };
});

/** The barrier bulges round each parked taxi: a taper in, straight past it, a taper out. */
const BULGE = 4.25;
const BULGE_FLAT = 6.5;
const BULGE_TAPER = 16;
/** Distance from the centreline to whatever is solid on that side (+1 left, -1 right), and how fast it changes with s. */
export function wallAt(s: number, side: number): { at: number; slope: number } {
  for (const o of OBSTACLES) {
    if (o.lateral * side < 0) continue;
    const d = deltaS(o.s, s);
    const a = Math.abs(d);
    if (a >= BULGE_FLAT + BULGE_TAPER) continue;
    if (a <= BULGE_FLAT) return { at: WALL_AT - BULGE, slope: 0 };
    return { at: WALL_AT - BULGE * (1 - (a - BULGE_FLAT) / BULGE_TAPER), slope: (Math.sign(d) * BULGE) / BULGE_TAPER };
  }
  return { at: WALL_AT, slope: 0 };
}
