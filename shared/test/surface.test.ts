import test from "node:test";
import assert from "node:assert/strict";
import { ROAD_HALF, TRACK_LENGTH, WALL_AT, CARS, NO_INPUT, PHYSICS_DT, createCar, createRide, roadHeight, stepCar, stepRide, trackPoint } from "../src/index";

test("the road is clean: no holes, humps or steps anywhere", () => {
  let low = 0;
  let high = 0;
  let steepest = 0;
  for (let s = 0; s < TRACK_LENGTH; s += 0.5)
    for (let l = -12; l <= 12; l += 0.5) {
      const h = roadHeight(s, l);
      low = Math.min(low, h);
      high = Math.max(high, h);
      steepest = Math.max(steepest, Math.abs(roadHeight(s + 0.25, l) - h), Math.abs(roadHeight(s, l + 0.25) - h));
    }
  console.log(`lowest ${(low * 1000).toFixed(1)} mm, highest ${(high * 1000).toFixed(1)} mm, most in 25 cm ${(steepest * 1000).toFixed(1)} mm`);
  assert.ok(low >= -0.0101 && high <= 0 && steepest < 0.003);
  assert.equal(Math.abs(roadHeight(100, 11.5)), 0);
});

test("nothing stands on the road: a car rolls the whole lap in every lane untouched", () => {
  for (let l = -ROAD_HALF + 1; l <= ROAD_HALF - 1; l += 1.5)
    for (let s = 0; s < TRACK_LENGTH; s += 2) {
      const p = trackPoint(s, l);
      const c = createCar(p.x, p.z, p.heading);
      c.vx = p.tx * 40;
      c.vz = p.tz * 40;
      stepCar(c, NO_INPUT, CARS.malabar, PHYSICS_DT);
      assert.ok(c.impact === 0 && Math.hypot(c.vx, c.vz) > 39, `hit something at ${s.toFixed(0)} m, lane ${l}`);
    }
  assert.ok(WALL_AT > ROAD_HALF);
});

test("the body rides level at any speed and the front wing never sinks into the road", () => {
  for (const kmh of [40, 120, 300]) {
    const r = createRide();
    let worst = 1;
    for (let s = 100; s < TRACK_LENGTH - 100; s += kmh / 3.6 / 60) {
      const lateral = Math.sin(s / 60) * 8;
      const p = trackPoint(s, lateral);
      stepRide(r, p.x, p.z, p.heading, 1 / 60);
      assert.ok(Math.abs(r.heave) < 0.02 && Math.abs(r.pitch) < 0.01 && Math.abs(r.roll) < 0.015);
      for (const side of [-0.95, 0, 0.95]) worst = Math.min(worst, r.heave - r.pitch * 2.6 + r.roll * side + 0.06 - roadHeight(s + 2.6, lateral + side));
    }
    assert.ok(worst > 0, `${worst}`);
  }
});
