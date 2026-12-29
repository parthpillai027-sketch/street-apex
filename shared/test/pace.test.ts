import test from "node:test";
import assert from "node:assert/strict";
import { CARS, LapTracker, PHYSICS_DT, TRACK_LENGTH, autopilot, createCar, gridSlot, paceMs, splitAt, stepCar } from "../src/index";

test("splits hit the recorded sector times exactly and never run backwards", () => {
  const sectors = [16000, 17500, 15900];
  assert.equal(Math.round(splitAt(sectors, 0)), 0);
  assert.equal(Math.round(splitAt(sectors, TRACK_LENGTH / 3)), 16000);
  assert.equal(Math.round(splitAt(sectors, (2 * TRACK_LENGTH) / 3)), 33500);
  assert.equal(Math.round(splitAt(sectors, TRACK_LENGTH)), 49400);
  for (let d = 5; d <= TRACK_LENGTH; d += 5) assert.ok(splitAt(sectors, d) > splitAt(sectors, d - 5));
});

test("a real lap in another car at another pace is reconstructed closely", () => {
  const spec = CARS.colaba;
  const g = gridSlot(0);
  const c = createCar(g.x, g.z, g.heading);
  const tr = new LapTracker(c.s, null);
  const seen: [number, number][] = [];
  let t = 0;
  while (tr.laps.length < 2 && t < 200_000) {
    stepCar(c, autopilot(c, spec, { pace: 0.76 }), spec, PHYSICS_DT);
    tr.update(c.s, (t += PHYSICS_DT * 1000));
    if (tr.laps.length === 1) seen.push([tr.dist - TRACK_LENGTH, tr.currentLapMs(t)]);
  }
  const worst = Math.max(...seen.map(([d, ms]) => Math.abs(splitAt(tr.laps[1]!.sectors, d) - ms)));
  console.log("worst split error", Math.round(worst), "ms");
  assert.ok(worst < 500, `${worst} ms`);
});

test("race gaps carry over laps", () => {
  const lap = paceMs(TRACK_LENGTH);
  assert.ok(lap > 40_000 && lap < 60_000, `${lap}`);
  assert.ok(Math.abs(paceMs(TRACK_LENGTH * 2 + 500) - paceMs(500) - lap * 2) < 1);
  const gap = paceMs(1000) - paceMs(920);
  assert.ok(gap > 700 && gap < 3000, `80 m is ${gap} ms`);
});
