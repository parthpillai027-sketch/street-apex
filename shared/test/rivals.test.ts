import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CARS, CAR_BOX, DIFFICULTIES, LapTracker, OBSTACLES, PHYSICS_DT, PLAYER_SLOT, RACE_LAPS, WALL_AT, autopilot, collideWithCar, createCar, createRivals, deltaS, finishTime,
  formatLap, gradeFor, gridSlot, pushClear, resetToTrack, stepCar, stepRivals, trackPoint, type CarInput, type CarState, type Difficulty,
} from "../src/index";

function race(level: Difficulty, seed: number, drive: (c: CarState, t: number) => CarInput, limit = 260) {
  const g = gridSlot(PLAYER_SLOT);
  const me = createCar(g.x, g.z, g.heading);
  const mine = new LapTracker(me.s, null);
  const rivals = createRivals(level, seed);
  const out = { overlaps: 0, wide: 0, swaps: 0, place: 4, stood: 0, t: 0 };
  while (mine.laps.length < RACE_LAPS && out.t < limit) {
    out.t += PHYSICS_DT;
    stepCar(me, drive(me, out.t), CARS.malabar, PHYSICS_DT);
    for (const r of rivals) collideWithCar(me, r.car);
    mine.update(me.s, out.t * 1000);
    stepRivals(rivals, me, mine.dist, out.t * 1000, PHYSICS_DT);
    const all = [me, ...rivals.map((r) => r.car)];
    for (const a of all) for (const b of all) if (a !== b) {
      const p = pushClear(a, b);
      if (p && Math.hypot(p.x, p.z) > 0.1) out.overlaps++;
    }
    for (const r of rivals) {
      out.wide = Math.max(out.wide, Math.abs(r.car.lateral));
      if (out.t > 8 && r.car.forward < 4) out.stood += PHYSICS_DT;
      assert.ok(Number.isFinite(r.car.x + r.car.z));
    }
    const place = 1 + rivals.filter((r) => r.tracker.dist > mine.dist).length;
    if (place !== out.place) out.swaps++;
    out.place = place;
  }
  return { ...out, mine, rivals };
}
/** Somebody decent on a keyboard: no nitro, never quite flat out */
const steady = (cap: number, pace: number) => (c: CarState) => ({ ...autopilot(c, CARS.malabar, { pace }), nitro: false, ...(c.forward > cap ? { throttle: 0 } : {}) });

test("a solo race is a real race: the level decides, and rivals differ from each other", () => {
  const places: Record<string, number> = {};
  for (const level of DIFFICULTIES) {
    const r = race(level, 1, steady(80, 0.75));
    places[level] = r.place;
    const ends = r.rivals.map((x) => finishTime(x, r.t * 1000).ms);
    console.log(level, `player P${r.place} ${formatLap(r.mine.crossedAt)} (${gradeFor(r.mine.crossedAt)}), rivals`, ends.map(formatLap).join(" "), `swaps ${r.swaps}`);
    assert.equal(r.overlaps, 0);
    assert.ok(r.wide < WALL_AT);
    assert.ok(r.stood < 4, `stood still ${r.stood} s`);
    assert.ok(new Set(ends.map((e) => Math.round(e / 300))).size === 3, "no two finish together every time");
  }
  assert.ok(places.easy! < places.hard!, "Easy is easier than Hard");
});

test("rivals start ahead of the player and get past one who has stopped", () => {
  assert.ok(createRivals().every((r) => deltaS(gridSlot(PLAYER_SLOT).s, r.car.s) > CAR_BOX[1] * 2));
  const r = race("medium", 2, (c, t) => ({ ...autopilot(c, CARS.malabar, { pace: 1 }), ...(t > 45 && t < 75 ? { throttle: 0, nitro: false, brake: c.forward > 2 ? 1 : 0 } : {}) }));
  assert.equal(r.overlaps, 0);
  assert.ok(r.stood < 4);
  assert.ok(r.place > 1);
});

test("nothing on the road can hold a car that keeps its foot down", () => {
  const gas: CarInput = { throttle: 1, brake: 0, steer: 0, handbrake: false, nitro: false };
  let worst = 0;
  const spots = [...Array(60)].flatMap((_, k) => [1, -1].map((side) => ({ s: k * 60, side }))).concat(OBSTACLES.flatMap((o) => [-22, -12, -5, 0].map((d) => ({ s: o.s + d, side: Math.sign(o.lateral) }))));
  for (const { s, side } of spots) {
    const p = trackPoint(s, side * 7);
    const c = createCar(p.x, p.z, p.heading + (side * Math.PI) / 2);
    let t = 0;
    while (t < 12 && c.forward < 20) {
      stepCar(c, gas, CARS.malabar, PHYSICS_DT);
      t += PHYSICS_DT;
    }
    worst = Math.max(worst, t);
  }
  assert.ok(worst < 5, `held for ${worst.toFixed(1)} s`);
  for (const o of OBSTACLES) {
    const p = trackPoint(o.s - 60, o.lateral);
    const c = createCar(p.x, p.z, p.heading);
    c.vx = p.tx * 60;
    c.vz = p.tz * 60;
    let slowest = 60;
    for (let i = 0; i < 480; i++) {
      stepCar(c, gas, CARS.malabar, PHYSICS_DT);
      slowest = Math.min(slowest, c.forward);
    }
    assert.ok(slowest > 25, `a parked taxi took a car from 60 to ${slowest.toFixed(0)} m/s`);
  }
});

test("a reset never lands on another car", () => {
  const p = trackPoint(900, 0);
  const c = createCar(p.x, p.z, p.heading);
  const others = [0, 5].map((l) => trackPoint(900, l));
  resetToTrack(c, others);
  assert.ok(others.every((o) => !pushClear(c, o)));
});
