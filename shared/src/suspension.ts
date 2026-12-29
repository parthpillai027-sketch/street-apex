import { projectToTrack } from "./track";
import { roadHeight } from "./surface";

/** What the four wheels and the body are doing. Visual only: lap times and the server never see it. */
export interface Ride {
  /** ground contact height per wheel: front left, front right, rear left, rear right */
  wheel: number[];
  fall: number[];
  heave: number;
  heaveV: number;
  /** nose down positive */
  pitch: number;
  pitchV: number;
  /** left side up positive */
  roll: number;
  rollV: number;
  /** hardest upward knock since last read, m/s */
  jolt: number;
  x: number;
  z: number;
  heading: number;
  index: number;
  fresh: boolean;
}
export const createRide = (): Ride => ({
  wheel: [0, 0, 0, 0], fall: [0, 0, 0, 0], heave: 0, heaveV: 0, pitch: 0, pitchV: 0, roll: 0, rollV: 0, jolt: 0, x: 0, z: 0, heading: 0, index: -1, fresh: true,
});

const RADIUS = 0.36;
/** x left, z forward, half the tread width */
const WHEELS = [[0.8475, 1.8, 0.13], [-0.8475, 1.8, 0.13], [0.7975, -1.8, 0.18], [-0.7975, -1.8, 0.18]] as const;
const REACH = [-0.24, -0.12, 0, 0.12, 0.24].map((d) => [d, RADIUS - Math.sqrt(RADIUS * RADIUS - d * d)] as const);
/** Lowest points of the body: front wing tips and middle, floor corners. x left, z forward, height at rest */
const BELLY = [[0.95, 2.6, 0.06], [0, 2.6, 0.06], [-0.95, 2.6, 0.06], [0.7, 0.9, 0.06], [-0.7, 0.9, 0.06], [0.7, -1.5, 0.06], [-0.7, -1.5, 0.06]] as const;
/** springs push the wheel down much harder than gravity would */
const DROOP = 320;
/** body spring rate, rad/s: a race car is stiff, so it is thrown about rather than wallowing */
const BODY = 44;
const DAMPING = 0.26;

/** Lowest a round tyre can sit here: a hole narrower than the wheel only lets it in part way. */
export function contactHeight(s: number, lateral: number, along: number, across: number, half: number) {
  let top = -Infinity;
  for (const [d, lift] of REACH)
    for (const w of [-half, 0, half]) top = Math.max(top, roadHeight(s + along * d - across * w, lateral + across * d + along * w) - lift);
  return top;
}

export function stepRide(r: Ride, x: number, z: number, heading: number, dt: number) {
  const moved = Math.hypot(x - r.x, z - r.z);
  const jump = r.fresh || moved > 25;
  const n = jump ? 1 : Math.min(24, Math.max(1, Math.ceil(moved / 0.22), Math.ceil(dt * 120)));
  const h = dt / n;
  const turn = Math.atan2(Math.sin(heading - r.heading), Math.cos(heading - r.heading));
  const [x0, z0, a0] = jump ? [x, z, heading] : [r.x, r.z, r.heading];
  for (let i = 1; i <= n; i++) {
    const u = i / n;
    const cx = x0 + (x - x0) * u;
    const cz = z0 + (z - z0) * u;
    const a = jump ? heading : a0 + turn * u;
    const sin = Math.sin(a);
    const cos = Math.cos(a);
    for (let k = 0; k < 4; k++) {
      const [wx, wz, half] = WHEELS[k]!;
      const p = projectToTrack(cx + sin * wz + cos * wx, cz + cos * wz - sin * wx, r.index);
      if (k === 0) r.index = p.index;
      // Heading relative to the road, as steps along it and to its left
      const ground = contactHeight(p.s, p.lateral, sin * p.tx + cos * p.tz, sin * p.tz - cos * p.tx, half);
      const was = r.wheel[k]!;
      if (jump) {
        r.wheel[k] = ground;
        r.fall[k] = 0;
      } else if (ground >= was) {
        if (h > 0) r.jolt = Math.max(r.jolt, Math.min(8, (ground - was) / h));
        r.wheel[k] = ground;
        r.fall[k] = 0;
      } else {
        r.fall[k]! += DROOP * h;
        r.wheel[k] = Math.max(ground, was - r.fall[k]! * h);
      }
    }
    const [fl, fr, rl, rr] = r.wheel as [number, number, number, number];
    const heave = (fl + fr + rl + rr) / 4;
    const pitch = (rl + rr - fl - fr) / 2 / 3.6;
    const roll = (fl + rl - fr - rr) / 2 / 1.645;
    if (jump) {
      Object.assign(r, { heave, pitch, roll, heaveV: 0, pitchV: 0, rollV: 0, fresh: false });
      continue;
    }
    r.heaveV += (BODY * BODY * (heave - r.heave) - 2 * DAMPING * BODY * r.heaveV) * h;
    r.pitchV += (BODY * BODY * (pitch - r.pitch) - 2 * DAMPING * BODY * r.pitchV) * h;
    r.rollV += (BODY * BODY * (roll - r.roll) - 2 * DAMPING * BODY * r.rollV) * h;
    r.heave += r.heaveV * h;
    r.pitch += r.pitchV * h;
    r.roll += r.rollV * h;
  }
  // Bottoming out: the wing and floor strike the road rather than sink into it
  let sunk = 0;
  for (const [bx, bz, rest] of BELLY) {
    const p = projectToTrack(x + Math.sin(heading) * bz + Math.cos(heading) * bx, z + Math.cos(heading) * bz - Math.sin(heading) * bx, r.index);
    sunk = Math.max(sunk, roadHeight(p.s, p.lateral) + 0.008 - (r.heave - r.pitch * bz + r.roll * bx + rest));
  }
  if (sunk > 0) {
    r.heave += sunk;
    r.heaveV = Math.max(r.heaveV, 0);
  }
  r.x = x;
  r.z = z;
  r.heading = heading;
}
