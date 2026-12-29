import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CARS, CAR_BOX, LapTracker, PHYSICS_DT, PLAYER_SLOT, WALL_AT, autopilot, collideWithCar, createCar, createRivals, deltaS, formatLap, gridSlot, pushClear, stepCar, stepRivals,
  type CarInput, type CarState,
} from "../src/index";

function race(seconds: number, drive: (c: CarState, t: number) => CarInput) {
  const g = gridSlot(PLAYER_SLOT);
  const me = createCar(g.x, g.z, g.heading);
  const mine = new LapTracker(me.s, null);
  const rivals = createRivals();
  const out = { overlaps: 0, wide: 0, near: 0, order: 0, laps: rivals.map((r) => r.tracker.laps), mine, rivals };
  let stood = 0;
  for (let i = 0; i < seconds / PHYSICS_DT; i++) {
    const t = i * PHYSICS_DT;
    stepCar(me, drive(me, t), CARS.malabar, PHYSICS_DT);
    for (const r of rivals) collideWithCar(me, r.car);
    mine.update(me.s, t * 1000);
    stepRivals(rivals, me, mine.dist, t * 1000, PHYSICS_DT);
    const all = [me, ...rivals.map((r) => r.car)];
    for (const a of all) for (const b of all) if (a !== b) {
      const p = pushClear(a, b);
      if (p && Math.hypot(p.x, p.z) > 0.1) out.overlaps++;
    }
    for (const r of rivals) {
      out.wide = Math.max(out.wide, Math.abs(r.car.lateral));
      if (t > 8 && r.car.forward < 4) stood += PHYSICS_DT;
      assert.ok(Number.isFinite(r.car.x + r.car.z));
    }
    if (rivals.some((r) => Math.abs(deltaS(me.s, r.car.s)) < 120)) out.near += PHYSICS_DT;
  }
  return { ...out, stood };
}

test("rivals start ahead of the player and race to the end without stopping", () => {
  assert.ok(createRivals().every((r) => deltaS(gridSlot(PLAYER_SLOT).s, r.car.s) > CAR_BOX[1] * 2));
  const r = race(170, (c) => autopilot(c, CARS.malabar, { pace: 0.8 }));
  console.log("rivals", r.laps.map((l) => l.map((x) => formatLap(x.lapMs)).join(" ")).join(" | "), "player", r.mine.laps.map((l) => formatLap(l.lapMs)).join(" "),
    `near ${r.near.toFixed(0)}/170 s, overlaps ${r.overlaps}, stood ${r.stood.toFixed(1)} s, widest ${r.wide.toFixed(1)}`);
  assert.ok(r.laps.every((l) => l.length >= 2), "everyone laps");
  assert.ok(r.wide < WALL_AT);
  assert.ok(r.stood < 3, `stood still ${r.stood} s`);
  assert.ok(r.near > 120, `a rival within 120 m for only ${r.near} s`);
  assert.equal(r.overlaps, 0);
});

test("rivals get past a player who has stopped on the racing line, and wait for one who is slow", () => {
  const r = race(100, (c, t) => ({ ...autopilot(c, CARS.malabar, { pace: 0.6 }), ...(t > 20 && t < 40 ? { throttle: 0, nitro: false, brake: c.forward > 2 ? 1 : 0 } : c.forward > 45 ? { throttle: 0, nitro: false } : {}) }));
  console.log("slow player", `near ${r.near.toFixed(0)}/100 s, overlaps ${r.overlaps}, stood ${r.stood.toFixed(1)} s, leads`, r.rivals.map((x) => Math.round(x.tracker.dist - r.mine.dist)).join(" "));
  assert.equal(r.overlaps, 0);
  assert.ok(r.stood < 4);
  assert.ok(r.near > 70, `out of sight for ${100 - r.near} s`);
});
