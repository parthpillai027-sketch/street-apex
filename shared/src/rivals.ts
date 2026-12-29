import { CARS, type CarId } from "./cars";
import { autopilot } from "./driver";
import { collideWithCar, createCar, pushClear, resetToTrack, slipstreamFrom, stepCar, type CarState, type OtherCar } from "./physics";
import { LapTracker, RACE_LAPS } from "./race";
import { TRACK_LENGTH, deltaS, gridSlot } from "./track";

export const DIFFICULTIES = ["easy", "medium", "hard"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

/** speed: share of the car's top speed used on the straights. pace: share of its grip used in corners. shade: most they ease off when far ahead. */
const LEVEL: Record<Difficulty, { speed: number; pace: number; calm: number; nitro: boolean; shade: number }> = {
  easy: { speed: 0.77, pace: 0.68, calm: 0.8, nitro: false, shade: 0.11 },
  medium: { speed: 0.89, pace: 0.8, calm: 1, nitro: false, shade: 0.06 },
  hard: { speed: 0.99, pace: 0.9, calm: 1.7, nitro: true, shade: 0.03 },
};

export interface Driver {
  carId: CarId;
  /** added to the level's speed and pace */
  speed: number;
  pace: number;
  /** where on the road this driver likes to run, metres left of centre */
  home: number;
  /** seconds between mistakes, on average */
  slipEvery: number;
  /** moves across to cover a car trying to come past */
  defends: boolean;
  /** metres left between bodywork centres when passing */
  room: number;
}

/** In grid order. The player starts behind them, so all three are in view from the first second. */
export const RIVAL_DRIVERS: Driver[] = [
  // Flat out everywhere, shuts the door, and pays for it now and then
  { carId: "colaba", speed: 0.025, pace: 0.07, home: 2.4, slipEvery: 24, defends: true, room: 3 },
  // Never spectacular, hardly ever wrong
  { carId: "bandra", speed: -0.03, pace: 0, home: -2.6, slipEvery: 75, defends: false, room: 3.8 },
  // Quick on the straights, untidy in the corners
  { carId: "worli", speed: 0.015, pace: -0.07, home: 0.4, slipEvery: 15, defends: false, room: 3.3 },
];
export const PLAYER_SLOT = RIVAL_DRIVERS.length;

export interface Rival extends Driver {
  slot: number;
  level: Difficulty;
  lane: number;
  car: CarState;
  prev: { x: number; z: number; heading: number };
  tracker: LapTracker;
  stuck: number;
  /** seconds left of the current mistake, and which way it takes the car */
  slip: number;
  slipSide: number;
  /** race time at the flag, ms */
  finish: number | null;
  rnd: number;
}

const roll = (r: Rival) => (r.rnd = (r.rnd * 16807) % 2147483647) / 2147483647;

export const createRivals = (level: Difficulty = "medium", seed = 1): Rival[] => RIVAL_DRIVERS.map((d, slot) => {
  const g = gridSlot(slot);
  const car = createCar(g.x, g.z, g.heading);
  return {
    ...d, slot, level, lane: g.lateral, car, prev: { x: g.x, z: g.z, heading: g.heading }, tracker: new LapTracker(car.s, null), stuck: 0,
    slip: 0, slipSide: 1, finish: null, rnd: 1 + ((seed * 7919 + slot * 104729) % 2147483000),
  };
});

const EDGE = 8.6;

/** One physics step for the computer drivers. `player` counts as another car on the road. */
export function stepRivals(rivals: Rival[], player: CarState, playerDist: number, clock: number, dt: number) {
  for (const r of rivals) {
    const c = r.car;
    const spec = CARS[r.carId];
    const level = LEVEL[r.level];
    Object.assign(r.prev, { x: c.x, z: c.z, heading: c.heading });
    const others: (CarState & OtherCar)[] = [player, ...rivals.filter((o) => o !== r).map((o) => o.car)];

    // Pull out round slower traffic, and leave room for anyone alongside
    let want = r.home;
    let follow = Infinity;
    const behind = deltaS(player.s, c.s);
    if (r.defends && r.finish === null && behind > 8 && behind < 28 && player.forward > c.forward) want = Math.max(-6, Math.min(6, player.lateral));
    if (r.slip > 0) want += r.slipSide * 4.5;
    for (const o of others) {
      const d = deltaS(c.s, o.s);
      const closing = c.forward - o.forward;
      if (d < -7 || d > 14 + Math.max(0, closing) * 1.6) continue;
      if (Math.abs(want - o.lateral) < r.room - 0.4) {
        const side = Math.abs(c.lateral - o.lateral) > 1 ? Math.sign(c.lateral - o.lateral) : o.lateral > 0 ? -1 : 1;
        want = o.lateral + side * r.room;
        if (Math.abs(want) > EDGE) want = o.lateral - side * r.room;
      }
      if (d > 0 && d < 9 + Math.max(0, closing) * 0.7 && Math.abs(c.lateral - o.lateral) < 2.5) follow = Math.min(follow, o.forward);
    }
    want = Math.max(-EDGE, Math.min(EDGE, want));
    r.lane += Math.max(-6 * dt, Math.min(6 * dt, want - r.lane));

    // Now and then somebody runs wide and has to lift
    if (r.slip > 0) r.slip -= dt;
    else if (clock > 6000 && roll(r) < dt / (r.slipEvery * level.calm)) {
      r.slip = 0.9 + roll(r) * 0.9;
      r.slipSide = roll(r) < 0.5 ? -1 : 1;
    }

    // Each drives to their own ability. Distance to the player only shades it: a few per cent either way, most on Easy, never a tow rope.
    const lead = r.tracker.dist - playerDist;
    const shade = lead > 50 ? -level.shade * Math.min(1, (lead - 50) / 250) : lead < -50 ? 0.03 * Math.min(1, (-lead - 50) / 200) : 0;
    const home = r.finish !== null;
    const cap = spec.topSpeed * (home ? 0.7 : level.speed + r.speed + shade);
    const input = autopilot(c, spec, { pace: home ? 0.6 : level.pace + r.pace + shade, lateral: r.lane });
    if (!level.nitro || home || lead > 60) input.nitro = false;
    if (r.slip > 0) Object.assign(input, { throttle: 0, nitro: false });
    if (c.forward > Math.min(input.nitro ? Infinity : cap, Math.max(6, follow + 0.5))) {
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
    if (r.stuck > 1.5) {
      // Beside whoever is in the way, not nose to tail with them again
      resetToTrack(c, others.flatMap((o) => [o, { x: o.x - Math.sin(o.heading) * 4, z: o.z - Math.cos(o.heading) * 4, heading: o.heading }]));
      Object.assign(r.prev, { x: c.x, z: c.z, heading: c.heading });
      r.stuck = 0;
    }
    for (const e of r.tracker.update(c.s, clock)) if (e.type === "lap" && e.lap === RACE_LAPS) r.finish = r.tracker.crossedAt;
  }
}

/** Race time at the flag; for anyone still out there, worked out from the speed they have averaged so far. */
export function finishTime(r: Rival, clock: number): { ms: number; estimated: boolean } {
  if (r.finish !== null) return { ms: r.finish, estimated: false };
  const left = RACE_LAPS * TRACK_LENGTH - r.tracker.dist;
  return { ms: clock + (left / Math.max(20, (r.tracker.dist / Math.max(1, clock)) * 1000)) * 1000, estimated: true };
}

export const GRADES = ["S", "A", "B", "C"] as const;
export type Grade = (typeof GRADES)[number];
/** Slowest three-lap time for each grade, ms. The clock does not care how good the rivals were. */
export const GRADE_TIMES: Record<Exclude<Grade, "C">, number> = { S: 141_000, A: 150_000, B: 162_000 };
export const gradeFor = (ms: number): Grade => (["S", "A", "B"] as const).find((g) => ms <= GRADE_TIMES[g]) ?? "C";
