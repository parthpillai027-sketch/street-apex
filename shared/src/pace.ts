import { CARS } from "./cars";
import { autopilot } from "./driver";
import { PHYSICS_DT, createCar, stepCar } from "./physics";
import { LapTracker, SECTORS } from "./race";
import { TRACK_LENGTH, gridSlot } from "./track";

const STEP = 20;
const BINS = Math.ceil(TRACK_LENGTH / STEP);

let curve: Float64Array | null = null;

/** Time against distance over one flying lap by the autopilot. Built once, on first use. */
function reference() {
  if (curve) return curve;
  const spec = CARS.malabar;
  const g = gridSlot(0);
  const c = createCar(g.x, g.z, g.heading);
  const tracker = new LapTracker(c.s, null);
  const at = new Float64Array(BINS + 1);
  let t = 0;
  let start: number | null = null;
  let bin = 1;
  let last = tracker.dist;
  while (bin <= BINS && t < 200_000) {
    stepCar(c, autopilot(c, spec, { pace: 0.86 }), spec, PHYSICS_DT);
    t += PHYSICS_DT * 1000;
    tracker.update(c.s, t);
    // The second lap: rolling start, like every timed lap.
    const d = tracker.dist - TRACK_LENGTH;
    if (d >= 0 && start === null) start = t - (d / Math.max(0.01, d - last)) * PHYSICS_DT * 1000;
    while (start !== null && bin <= BINS && d >= Math.min(bin * STEP, TRACK_LENGTH)) at[bin++] = t - start;
    last = d;
  }
  return (curve = at);
}

const lookup = (d: number) => {
  const r = reference();
  const x = Math.max(0, Math.min(TRACK_LENGTH, d));
  const i = Math.min(BINS - 1, Math.floor(x / STEP));
  const end = Math.min((i + 1) * STEP, TRACK_LENGTH);
  return r[i]! + ((r[i + 1]! - r[i]!) * (x - i * STEP)) / (end - i * STEP);
};

/** ms a typical car needs to cover this race distance. Differences between two cars read as a time gap. */
export function paceMs(dist: number) {
  const laps = Math.floor(dist / TRACK_LENGTH);
  return laps * lookup(TRACK_LENGTH) + lookup(dist - laps * TRACK_LENGTH);
}

/** How far into its lap a recorded time was when it passed `dist` metres, from its sector times alone. */
export function splitAt(sectors: readonly number[], dist: number) {
  const len = TRACK_LENGTH / SECTORS;
  const i = Math.max(0, Math.min(SECTORS - 1, Math.floor(dist / len)));
  const a = lookup(i * len);
  const share = (lookup(dist) - a) / (lookup((i + 1) * len) - a);
  return sectors.slice(0, i).reduce((x, y) => x + y, 0) + share * sectors[i]!;
}
