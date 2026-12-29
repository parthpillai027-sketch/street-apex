import type { CarSpec } from "./cars";
import { ROAD_ASSIST, maxLateralAccel, wrapAngle, type CarInput, type CarState } from "./physics";
import { deltaS, OBSTACLES, trackPoint } from "./track";

/**
 * Autopilot. Drives the menu demo, brings cars home after the flag, and
 * lets the test suite lap the circuit without a human.
 */
export function autopilot(c: CarState, spec: CarSpec, opts: { pace?: number; lateral?: number } = {}): CarInput {
  const pace = opts.pace ?? 0.92;
  const v = Math.max(c.forward, 1);

  // Work from the direction of travel: in a corner the nose points inside it.
  const course = c.forward > 5 ? Math.atan2(c.vx, c.vz) : c.heading;
  let lane = opts.lateral ?? 0;
  for (const o of OBSTACLES) {
    const d = deltaS(c.s, o.s);
    if (d > -6 && d < 70 && Math.abs(lane - o.lateral) < 4) lane = o.lateral - Math.sign(o.lateral) * 4.5;
  }
  const aim = trackPoint(c.s + 8 + v * 0.32, lane);
  const err = wrapAngle(Math.atan2(aim.x - c.x, aim.z - c.z) - course);

  const flatOut = spec.topSpeed * (1 + spec.nitroBoost);
  let target = flatOut;
  for (let d = 0; d < 260; d += 8) {
    const k = Math.abs(trackPoint(c.s + d).k);
    if (k < 1e-4) continue;
    let vc = spec.topSpeed * 1.3;
    for (let i = 0; i < 5; i++) vc = Math.min(spec.topSpeed * 1.3, Math.sqrt(maxLateralAccel(spec, vc) / k));
    target = Math.min(target, Math.sqrt((vc * pace) ** 2 + 2 * 22 * d));
  }
  // Steering angle that holds the current radius, plus a correction towards the lane.
  const feedForward = ((1 - ROAD_ASSIST) * trackPoint(c.s + v * 0.3).k * v * v) / maxLateralAccel(spec, v);
  const lane2 = trackPoint(c.s, lane);
  const drift = (c.lateral - lane) * 0.014 + wrapAngle(course - lane2.heading) * 1.2;
  return {
    throttle: v < target ? 1 : 0,
    brake: v > target + 1.5 ? Math.min(1, (v - target) / 6) : 0,
    steer: Math.max(-1, Math.min(1, feedForward + err * 1.8 - drift)),
    handbrake: false,
    nitro: c.nitro > 0.3 && target >= flatOut - 1 && Math.abs(err) < 0.12,
  };
}
