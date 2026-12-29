import test from "node:test";
import assert from "node:assert/strict";
import {
  CELL, COLS, DAMAGE, OBSTACLES, OWNER, ROWS, TRACK_LENGTH, createRide, deltaS, gridSlot, roadHeight, stepRide, trackPoint, wrapS,
} from "../src/index";

const holes = DAMAGE.filter((d) => d.type === "pothole");
const deep = [...holes].sort((a, b) => b.depth - a.depth)[0]!;

test("damage is plentiful, deep, and clear of the grid and the taxis", () => {
  assert.ok(holes.length >= 100 && DAMAGE.length >= 200, `${holes.length} of ${DAMAGE.length}`);
  assert.ok(roadHeight(deep.s, deep.lateral) < -0.1, `deepest ${roadHeight(deep.s, deep.lateral)}`);
  for (let i = 0; i < 4; i++) assert.ok(roadHeight(gridSlot(i).s, gridSlot(i).lateral) > -0.06);
  for (const d of DAMAGE) for (const o of OBSTACLES) assert.ok(Math.abs(deltaS(o.s, d.s)) >= 13 || o.lateral * d.lateral <= 0);
});

test("the surface has no steps where cells meet, and is flat at the kerbs", () => {
  const e = 1e-4;
  for (let i = 0; i < ROWS; i += 1)
    for (let j = 1; j < COLS; j += 1) {
      const own = OWNER[i * COLS + j]!;
      if (own < 0 && i % 9) continue;
      const s = i * CELL;
      const l = j - COLS / 2;
      for (const t of [0.13, 0.61]) {
        assert.ok(Math.abs(roadHeight(wrapS(s - e), l + t) - roadHeight(s + e, l + t)) < 2e-3, `row ${i} col ${j}`);
        assert.ok(Math.abs(roadHeight(s + t, l - e) - roadHeight(s + t, l + e)) < 2e-3, `row ${i} col ${j}`);
      }
    }
  for (let s = 0; s < TRACK_LENGTH; s += 13) assert.equal(Math.abs(roadHeight(s, 11.5)), 0);
});

test("a wheel drops into a pothole, climbs out, and the body tilts and settles", () => {
  for (const kmh of [40, 120, 300]) {
    const r = createRide();
    const v = kmh / 3.6;
    let low = 0;
    let tilt = 0;
    // Left wheels through the middle of the hole
    for (let d = -14; d < 14 + v; d += v / 60) {
      const p = trackPoint(deep.s + d, deep.lateral - 0.82);
      stepRide(r, p.x, p.z, p.heading, 1 / 60);
      if (Math.abs(d) < 6) {
        low = Math.min(low, r.wheel[0]!);
        tilt = Math.max(tilt, Math.abs(r.roll));
      }
      for (let k = 0; k < 4; k++) assert.ok(r.wheel[k]! > -0.25 && r.wheel[k]! < 0.08);
      assert.ok(Math.abs(r.heave) < 0.15 && Math.abs(r.pitch) < 0.15 && Math.abs(r.roll) < 0.2, "stays sane");
    }
    console.log(`${kmh} km/h: wheel ${(low * 100).toFixed(1)} cm, tilt ${((tilt * 180) / Math.PI).toFixed(1)} deg, jolt ${r.jolt.toFixed(1)} m/s`);
    assert.ok(low < -0.03 && tilt > 0.004, `${kmh}: ${low} ${tilt}`);
  }
});

test("the front wing never sinks into the road", () => {
  const r = createRide();
  let worst = 1;
  for (let s = 100; s < TRACK_LENGTH - 100; s += 0.7) {
    const lateral = Math.sin(s / 60) * 8;
    const p = trackPoint(s, lateral);
    stepRide(r, p.x, p.z, p.heading, 1 / 60);
    for (const side of [-0.95, 0, 0.95]) worst = Math.min(worst, r.heave - r.pitch * 2.6 + r.roll * side + 0.06 - roadHeight(s + 2.6, lateral + side));
  }
  // The track curves between the two ways of finding the wing tip, hence a little slack
  assert.ok(worst > -0.03, `${worst}`);
});
