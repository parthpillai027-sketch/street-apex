import { CARS, type CarId } from "./cars";
import { autopilot } from "./driver";
import { collideWithCar, createCar, pushClear, resetToTrack, slipstreamFrom, stepCar, type CarState, type OtherCar } from "./physics";
import { LapTracker } from "./race";
import { deltaS, gridSlot } from "./track";

export interface Rival {
  slot: number;
  carId: CarId;
  /** share of the grip limit used in corners */
  pace: number;
  /** where on the road this driver likes to run, metres left of centre */
  home: number;
  lane: number;
  car: CarState;
  prev: { x: number; z: number; heading: number };
  tracker: LapTracker;
  stuck: number;
  /** the player's speed, averaged over a few seconds */
  keepTo: number;
}

/** Fastest first. The player starts behind them, so all three are in view from the first second. */
export const RIVAL_DRIVERS: { carId: CarId; pace: number; home: number }[] = [
  { carId: "colaba", pace: 0.88, home: 2.4 },
  { carId: "bandra", pace: 0.84, home: -2.6 },
  { carId: "worli", pace: 0.8, home: 0.4 },
];
export const PLAYER_SLOT = RIVAL_DRIVERS.length;

export const createRivals = (): Rival[] => RIVAL_DRIVERS.map((d, slot) => {
  const g = gridSlot(slot);
  const car = createCar(g.x, g.z, g.heading);
  return { ...d, slot, lane: g.lateral, car, prev: { x: g.x, z: g.z, heading: g.heading }, tracker: new LapTracker(car.s, null), stuck: 0, keepTo: 30 };
});

const EDGE = 8.6;

/** One physics step for the computer drivers. `player` counts as another car on the road. */
export function stepRivals(rivals: Rival[], player: CarState, playerDist: number, clock: number, dt: number) {
  for (const r of rivals) {
    const c = r.car;
    const spec = CARS[r.carId];
    Object.assign(r.prev, { x: c.x, z: c.z, heading: c.heading });
    const others: (CarState & OtherCar)[] = [player, ...rivals.filter((o) => o !== r).map((o) => o.car)];

    // Pull out round slower traffic, and leave room for anyone alongside
    let want = r.home;
    let follow = Infinity;
    for (const o of others) {
      const d = deltaS(c.s, o.s);
      const closing = c.forward - o.forward;
      if (d < -7 || d > 14 + Math.max(0, closing) * 1.6) continue;
      if (Math.abs(want - o.lateral) < 3) {
        const side = Math.abs(c.lateral - o.lateral) > 1 ? Math.sign(c.lateral - o.lateral) : o.lateral > 0 ? -1 : 1;
        want = o.lateral + side * 3.4;
        if (Math.abs(want) > EDGE) want = o.lateral - side * 3.4;
      }
      if (d > 0 && d < 9 + Math.max(0, closing) * 0.7 && Math.abs(c.lateral - o.lateral) < 2.5) follow = Math.min(follow, o.forward);
    }
    want = Math.max(-EDGE, Math.min(EDGE, want));
    r.lane += Math.max(-6 * dt, Math.min(6 * dt, want - r.lane));

    // Ease off when well clear of the player, press on when behind, so there is always somebody to race
    const lead = r.tracker.dist - playerDist;
    const pace = r.pace + (lead < -40 ? 0.05 : 0);
    // Far ahead means driving a little slower than the player has been, never so slow that it looks parked
    r.keepTo += (player.forward - r.keepTo) * Math.min(1, dt / 4);
    const cap = lead > 30 ? Math.max(12, r.keepTo + (65 - lead) * 0.4) : Infinity;
    const input = autopilot(c, spec, { pace, lateral: r.lane });
    if (lead > 30) input.nitro = false;
    if (c.forward > Math.min(cap, follow + 0.5)) {
      input.throttle = 0;
      input.nitro = false;
      if (c.forward > follow + 3) input.brake = Math.max(input.brake, 0.7);
    }
    c.slipstream += (slipstreamFrom(c, others) - c.slipstream) * 0.04;
    stepCar(c, input, spec, dt);
    for (const o of others) {
      collideWithCar(c, o);
      // Whatever is left of an overlap, the computer driver gives way
      const p = pushClear(c, o);
      if (p) {
        c.x += p.x;
        c.z += p.z;
      }
    }

    r.stuck = Math.abs(c.forward) < 4 ? r.stuck + dt : 0;
    // Only put back on the road once nobody is close enough to be landed on
    if (r.stuck > 3 && others.every((o) => Math.abs(deltaS(c.s, o.s)) > 12)) {
      resetToTrack(c);
      Object.assign(r.prev, { x: c.x, z: c.z, heading: c.heading });
      r.stuck = 0;
    }
    r.tracker.update(c.s, clock);
  }
}
