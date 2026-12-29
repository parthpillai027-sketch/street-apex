import type { CarSpec } from "./cars";
import { CAR_HALF_WIDTH, ROAD_HALF, TRACK, WALL_AT, projectToTrack, trackPoint, type Projection } from "./track";

/** Arcade vehicle model. Fixed-step, allocation-light, no rendering dependencies. */
export const PHYSICS_DT = 1 / 120;
/**
 * Keyboard assist: the car follows this share of the road's curve by itself, and settles
 * parallel to the road when the wheel is centred. Off while drifting or pointing the wrong way.
 */
export const ROAD_ASSIST = 0.45;
const MIN_TURN_RADIUS = 7;
const REVERSE_MAX = 13;

export interface CarInput {
  throttle: number;
  brake: number;
  /** -1 right .. +1 left */
  steer: number;
  handbrake: boolean;
  nitro: boolean;
}
export const NO_INPUT: CarInput = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false };

export interface CarState {
  x: number;
  z: number;
  /** forward = (sin h, cos h) */
  heading: number;
  vx: number;
  vz: number;
  yawRate: number;
  steer: number;
  /** 0..1 */
  nitro: number;
  nitroOn: boolean;
  /** Ran dry with the button held: waits for a fresh press or a useful refill */
  nitroSpent: boolean;
  drifting: boolean;
  braking: boolean;
  /** signed forward speed and leftward slip speed, m/s */
  forward: number;
  slip: number;
  slipstream: number;
  offroad: boolean;
  trackIndex: number;
  s: number;
  lateral: number;
  /** strongest hit since the caller last zeroed it, m/s */
  impact: number;
  /** side of the last wall or car contact, +1 left, -1 right */
  impactSide: number;
}

export function createCar(x: number, z: number, heading: number): CarState {
  const p = projectToTrack(x, z);
  return {
    x, z, heading, vx: 0, vz: 0, yawRate: 0, steer: 0, nitro: 0.5, nitroOn: false, nitroSpent: false, drifting: false, braking: false,
    forward: 0, slip: 0, slipstream: 0, offroad: false, trackIndex: p.index, s: p.s, lateral: p.lateral, impact: 0, impactSide: 0,
  };
}

/** Share of a tank needed to light the nitro: on a fresh press, and with the button still held from the last burst */
const NITRO_LIGHT = 0.05;
const NITRO_RELIGHT = 0.25;

export const maxLateralAccel = (spec: CarSpec, v: number) => spec.grip * (1 + 0.62 * (v / 60) ** 2);

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

export function wrapAngle(a: number): number {
  a = (a + Math.PI) % (2 * Math.PI);
  return a < 0 ? a + Math.PI : a - Math.PI;
}

/** How far the deepest corner of the car is into the wall on that side. */
function wallDepth(c: CarState, p: Projection, side: number) {
  let deep = 0;
  if (Math.abs(p.lateral) < WALL_AT - 4) return 0;
  const sin = Math.sin(c.heading);
  const cos = Math.cos(c.heading);
  const ahead = sin * p.tx + cos * p.tz;
  const left = sin * p.tz - cos * p.tx;
  const k = TRACK.samples[p.index]!.k;
  for (let i = 0; i < 4; i++) {
    const f = i & 1 ? CAR_BOX[1] : -CAR_BOX[1];
    const l = i & 2 ? CAR_HALF_WIDTH : -CAR_HALF_WIDTH;
    const along = f * ahead - l * left;
    // The road curves away from the straight line to the corner
    deep = Math.max(deep, side * (p.lateral + f * left + l * ahead - (k * along * along) / 2) - WALL_AT);
  }
  return deep;
}

export function stepCar(c: CarState, input: CarInput, spec: CarSpec, dt: number): void {
  const speed0 = Math.hypot(c.vx, c.vz);

  // Steering: quick to wind on, quicker to centre. Winds on slower at speed so key taps stay small.
  const steerTarget = clamp(input.steer, -1, 1);
  const steerRate = Math.abs(steerTarget) < Math.abs(c.steer) || steerTarget * c.steer < 0 ? 12 : 7.5 - 2 * Math.min(1, speed0 / 90);
  c.steer += (steerTarget - c.steer) * Math.min(1, steerRate * dt);

  let sin = Math.sin(c.heading);
  let cos = Math.cos(c.heading);
  let vf = c.vx * sin + c.vz * cos;

  // Drift holds until the car straightens out after the handbrake is released.
  if (input.handbrake && vf > 14) c.drifting = true;
  else if (c.drifting && !input.handbrake && (Math.abs(c.slip) < 0.09 * Math.abs(vf) || vf < 8)) c.drifting = false;

  // Yaw
  const v = Math.max(Math.abs(vf), 0.01);
  const yawMax = Math.min(v / MIN_TURN_RADIUS, maxLateralAccel(spec, v) / v);
  let yawTarget = c.steer * yawMax;
  if (c.drifting) yawTarget *= 1.5;
  else if (vf > 15) {
    const road = TRACK.samples[c.trackIndex]!;
    const off = wrapAngle(c.heading - Math.atan2(road.tx, road.tz));
    if (Math.abs(off) < 0.5) {
      yawTarget += ROAD_ASSIST * v * road.k - off * 1.4 * (1 - Math.abs(c.steer));
      yawTarget = clamp(yawTarget, -yawMax, yawMax);
    }
  }
  if (vf < 0) yawTarget = -yawTarget;
  c.yawRate += (yawTarget - c.yawRate) * Math.min(1, spec.response * dt);
  c.heading = wrapAngle(c.heading + c.yawRate * dt);
  sin = Math.sin(c.heading);
  cos = Math.cos(c.heading);
  vf = c.vx * sin + c.vz * cos;
  let vl = c.vx * cos - c.vz * sin;

  // Tyres: bleed off sideways speed and hand most of it back as forward speed.
  const k = c.drifting ? spec.driftGrip : 10;
  const vl2 = vl * Math.exp(-k * dt);
  const keep = c.drifting ? 0.93 : 0.86;
  const dir = vf < 0 ? -1 : 1;
  vf = dir * Math.sqrt(vf * vf + (vl * vl - vl2 * vl2) * keep);
  vl = vl2;

  // Nitro. Lighting it takes more than keeping it lit, and it goes out the moment the tank is dry,
  // so the small refills below cannot flick it on and off or keep it burning on nothing.
  if (!input.nitro) c.nitroSpent = false;
  const ready = c.nitroOn || c.nitro >= (c.nitroSpent ? NITRO_RELIGHT : NITRO_LIGHT);
  c.nitroOn = input.nitro && ready && vf > 4 && input.throttle > 0;
  if (c.nitroOn) {
    c.nitro -= dt / spec.nitroSeconds;
    if (c.nitro <= 0) {
      c.nitro = 0;
      c.nitroOn = false;
      c.nitroSpent = true;
    }
  } else c.nitro += dt * 0.022;
  if (c.drifting && Math.abs(vl) > 3) c.nitro += dt * 0.16 * spec.driftCharge * Math.min(1.4, Math.abs(vl) / 14);
  c.nitro += dt * 0.05 * c.slipstream;
  c.nitro = clamp(c.nitro, 0, 1);

  // Engine, brakes, drag
  const vmax = spec.topSpeed * (1 + (c.nitroOn ? spec.nitroBoost : 0) + 0.05 * c.slipstream);
  c.braking = input.brake > 0 && vf > 0.5;
  if (vf > vmax) vf -= (2 + (vf - vmax) * 0.9) * dt;
  else if (input.throttle > 0) {
    const power = spec.accel * (c.nitroOn ? 1.55 : 1) * (1 + 0.15 * c.slipstream);
    vf += power * input.throttle * (1 - (Math.max(vf, 0) / (vmax * 1.025)) ** 2.2) * dt;
  }
  if (input.brake > 0) {
    if (vf > 0.5) vf = Math.max(0, vf - input.brake * (26 + 0.24 * vf) * dt);
    else vf = Math.max(-REVERSE_MAX, vf - input.brake * 10 * dt);
  }
  if (input.throttle <= 0) vf -= Math.sign(vf) * Math.min(Math.abs(vf), (3 + 0.0011 * vf * vf) * dt);
  if (input.handbrake && vf > 0) vf = Math.max(0, vf - 5.5 * dt);
  c.offroad = Math.abs(c.lateral) > ROAD_HALF;
  if (c.offroad && Math.abs(vf) > 25) vf -= Math.sign(vf) * 7 * dt;

  c.vx = sin * vf + cos * vl;
  c.vz = cos * vf - sin * vl;
  c.x += c.vx * dt;
  c.z += c.vz * dt;

  // Walls. Every corner of the car counts, so a nose cannot poke through.
  let p = projectToTrack(c.x, c.z, c.trackIndex);
  const side = p.lateral < 0 ? -1 : 1;
  const deep = wallDepth(c, p, side);
  if (deep > 0) {
    const q = trackPoint(p.s, p.lateral - side * deep);
    const { tx: wx, tz: wz } = p;
    const wallHeading = Math.atan2(wx, wz);
    c.x = q.x;
    c.z = q.z;
    const nx = wz * side;
    const nz = -wx * side;
    const into = c.vx * nx + c.vz * nz;
    if (into > 0) {
      let along = c.vx * wx + c.vz * wz;
      along *= 1 - Math.min(0.4, Math.max(0, into - 2) * 0.014);
      along -= Math.sign(along) * Math.min(Math.abs(along), 19 * dt);
      const out = -into * 0.22;
      c.vx = wx * along + nx * out;
      c.vz = wz * along + nz * out;
      // Nudge the nose along the wall so a glancing hit does not pin the car.
      c.heading = wrapAngle(c.heading + wrapAngle((along >= 0 ? wallHeading : wallHeading + Math.PI) - c.heading) * Math.min(1, 8 * dt + into * 0.006));
      if (into > c.impact) {
        c.impact = into;
        c.impactSide = side;
      }
    }
    p = projectToTrack(c.x, c.z, p.index);
    // Turning the nose can swing a corner back in
    const still = wallDepth(c, p, side);
    if (still > 0) {
      const w = trackPoint(p.s, p.lateral - side * still);
      c.x = w.x;
      c.z = w.z;
      p = projectToTrack(c.x, c.z, p.index);
    }
  }
  c.trackIndex = p.index;
  c.s = p.s;
  c.lateral = p.lateral;

  if (speed0 < 0.05 && input.throttle === 0 && input.brake === 0) c.vx = c.vz = 0;
  sin = Math.sin(c.heading);
  cos = Math.cos(c.heading);
  c.forward = c.vx * sin + c.vz * cos;
  c.slip = c.vx * cos - c.vz * sin;
}

/** Push the car out of a circle. share = how much of the separation this car takes. */
function hitCircle(c: CarState, ox: number, oz: number, minDist: number, ovx: number, ovz: number, share: number, px = c.x, pz = c.z) {
  const dx = px - ox;
  const dz = pz - oz;
  const d = Math.hypot(dx, dz);
  if (d >= minDist || d < 1e-4) return false;
  const nx = dx / d;
  const nz = dz / d;
  c.x += nx * (minDist - d) * share;
  c.z += nz * (minDist - d) * share;
  const closing = (c.vx - ovx) * nx + (c.vz - ovz) * nz;
  if (closing < 0) {
    c.vx -= nx * closing * 1.25 * share;
    c.vz -= nz * closing * 1.25 * share;
    if (-closing > c.impact) {
      c.impact = -closing;
      c.impactSide = nx * Math.cos(c.heading) - nz * Math.sin(c.heading) > 0 ? -1 : 1;
    }
  }
  return true;
}

export interface OtherCar {
  x: number;
  z: number;
  heading: number;
  vx: number;
  vz: number;
}

export interface Box {
  x: number;
  z: number;
  heading: number;
}
/** Half width and half length of the drawn bodywork, with a finger of air round it */
export const CAR_BOX = [1.04, 3.12] as const;
const push = { x: 0, z: 0, depth: 0 };

/** Shortest way out of one rectangle for another: true and fills push when they overlap. */
function overlap(a: Box, ah: readonly [number, number], b: Box, bh: readonly [number, number]) {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  push.depth = Infinity;
  for (let i = 0; i < 4; i++) {
    const h = (i < 2 ? a.heading : b.heading) + (i % 2 ? Math.PI / 2 : 0);
    const ux = Math.sin(h);
    const uz = Math.cos(h);
    const d = dx * ux + dz * uz;
    const [ca, sa, cb, sb] = [Math.cos(a.heading - h), Math.sin(a.heading - h), Math.cos(b.heading - h), Math.sin(b.heading - h)];
    const depth = ah[1] * Math.abs(ca) + ah[0] * Math.abs(sa) + bh[1] * Math.abs(cb) + bh[0] * Math.abs(sb) - Math.abs(d);
    if (depth <= 0) return false;
    if (depth < push.depth) {
      push.depth = depth;
      push.x = d < 0 ? -ux : ux;
      push.z = d < 0 ? -uz : uz;
    }
  }
  return true;
}

function hitBox(c: CarState, o: Box, half: readonly [number, number], ovx: number, ovz: number, share: number) {
  if (!overlap(c, CAR_BOX, o, half)) return false;
  // Same bounce as a circle whose edge lies along the contact
  hitCircle(c, c.x - push.x, c.z - push.z, 1 + push.depth, ovx, ovz, share);
  return true;
}

/** The two cars' bodywork as rectangles, so nothing passes through anything. Both peers resolve half, so contact feels mutual. */
export function collideWithCar(c: CarState, o: OtherCar): boolean {
  if ((c.x - o.x) ** 2 + (c.z - o.z) ** 2 > 44) return false;
  return hitBox(c, o, CAR_BOX, o.vx, o.vz, 0.5);
}

/** What is left of an overlap once a frame's physics is done, taken entirely by this car before it is drawn. */
export function pushClear(view: Box, o: Box): { x: number; z: number } | null {
  if ((view.x - o.x) ** 2 + (view.z - o.z) ** 2 > 44 || !overlap(view, CAR_BOX, o, CAR_BOX)) return null;
  return { x: push.x * push.depth, z: push.z * push.depth };
}

/** 0..1 tow from the best-placed car ahead. */
export function slipstreamFrom(c: CarState, others: Iterable<OtherCar>): number {
  if (c.forward < 35) return 0;
  const sin = Math.sin(c.heading);
  const cos = Math.cos(c.heading);
  let best = 0;
  for (const o of others) {
    const dx = o.x - c.x;
    const dz = o.z - c.z;
    const ahead = dx * sin + dz * cos;
    const side = Math.abs(dx * cos - dz * sin);
    if (ahead < 4 || ahead > 42 || side > 3 || Math.cos(o.heading - c.heading) < 0.8) continue;
    best = Math.max(best, (1 - (ahead - 4) / 38) * (1 - side / 3));
  }
  return Math.min(1, best * 1.6);
}

const GEAR_TOPS = [0.13, 0.25, 0.38, 0.51, 0.64, 0.77, 0.89, 1.25];

/** Purely cosmetic gearbox, for the HUD and the engine note. rpm is 0..1. */
export function gearbox(spec: CarSpec, forward: number): { gear: number; rpm: number } {
  if (forward < -0.5) return { gear: -1, rpm: 0.25 + Math.min(0.5, -forward / REVERSE_MAX / 2) };
  const f = Math.max(0, forward) / spec.topSpeed;
  if (f < 0.006) return { gear: 0, rpm: 0.12 };
  const g = GEAR_TOPS.findIndex((t) => f <= t);
  const i = g < 0 ? GEAR_TOPS.length - 1 : g;
  const lo = i === 0 ? 0 : GEAR_TOPS[i - 1]!;
  const hi = i === GEAR_TOPS.length - 1 ? 1.12 : GEAR_TOPS[i]!;
  const u = Math.min(1, (f - lo) / (hi - lo));
  return { gear: i + 1, rpm: i === 0 ? 0.2 + 0.8 * u : 0.55 + 0.45 * u };
}

/** Put the car back on the road, stationary, facing the right way, and not on top of anybody. */
export function resetToTrack(c: CarState, others: readonly Box[] = []): void {
  const near = clamp(c.lateral, -6, 6);
  const free = [near, 0, 5, -5, 2.5, -2.5].map((l) => trackPoint(c.s, l)).find((p) => others.every((o) => !overlap(p, CAR_BOX, o, CAR_BOX)));
  const p = free ?? trackPoint(c.s, near);
  const at = projectToTrack(p.x, p.z, c.trackIndex);
  Object.assign(c, { x: p.x, z: p.z, heading: p.heading, vx: 0, vz: 0, yawRate: 0, steer: 0, drifting: false, forward: 0, slip: 0, lateral: at.lateral });
}
