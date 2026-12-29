import test from "node:test";
import assert from "node:assert/strict";
import {
  CARS, CAR_LIST, LATERAL_LIMIT, LapTracker, MIN_LAP_MS, NO_INPUT, PHYSICS_DT, TRACK, TRACK_LENGTH, WALL_AT,
  autopilot, collideWithCar, createCar, deltaS, formatLap, gridSlot, lapProblem, projectToTrack, slipstreamFrom, stepCar, trackPoint,
} from "../src/index";
import type { CarSpec } from "../src/index";

function lapWith(spec: CarSpec, laps = 2, pace = 0.92) {
  const g = gridSlot(0);
  const c = createCar(g.x, g.z, g.heading);
  const tracker = new LapTracker(c.s, null);
  let t = 0;
  let top = 0;
  let worst = 0;
  while (tracker.laps.length < laps && t < 400) {
    stepCar(c, autopilot(c, spec, { pace }), spec, PHYSICS_DT);
    t += PHYSICS_DT;
    top = Math.max(top, c.forward);
    worst = Math.max(worst, Math.abs(c.lateral));
    assert.ok(Number.isFinite(c.x + c.z + c.heading), "state stays finite");
    tracker.update(c.s, t * 1000);
  }
  return { tracker, top, worst, c };
}

test("circuit is drivable: no corner tighter than the walls allow, no road overlaps itself", () => {
  const tight = Math.max(...TRACK.samples.map((s) => Math.abs(s.k)));
  assert.ok(1 / tight > WALL_AT + 8, `min radius ${1 / tight}`);
  const S = TRACK.samples;
  for (let i = 0; i < S.length; i += 5)
    for (let j = i + 5; j < S.length; j += 5) {
      if (Math.abs(deltaS(i * TRACK.step, j * TRACK.step)) < 180) continue;
      assert.ok(Math.hypot(S[i]!.x - S[j]!.x, S[i]!.z - S[j]!.z) > 60, `road overlap at ${i},${j}`);
    }
});

test("projection inverts trackPoint", () => {
  for (let s = 0; s < TRACK_LENGTH; s += 37)
    for (const lat of [-12, 0, 9]) {
      const p = trackPoint(s, lat);
      const q = projectToTrack(p.x, p.z);
      assert.ok(Math.abs(deltaS(s, q.s)) < 0.6, `s ${s} -> ${q.s}`);
      assert.ok(Math.abs(q.lateral - lat) < 0.1);
    }
});

test("every car laps cleanly and times pass the server's sanity check", () => {
  const times: number[] = [];
  for (const spec of CAR_LIST) {
    const { tracker, top, worst } = lapWith(spec);
    assert.equal(tracker.laps.length, 2, `${spec.name} finished`);
    assert.ok(worst < LATERAL_LIMIT, `${spec.name} hit a wall`);
    for (const l of tracker.laps) assert.equal(lapProblem(l.lapMs, l.sectors), null);
    console.log(spec.name, formatLap(tracker.laps[1]!.lapMs), tracker.laps[1]!.sectors, `${Math.round(top * 3.6)} km/h`);
    times.push(tracker.laps[1]!.lapMs);
  }
  assert.ok(Math.max(...times) / Math.min(...times) < 1.05, "cars are within 5% of each other");
  console.log("length", Math.round(TRACK_LENGTH), "floor", formatLap(MIN_LAP_MS));
});

test("reversing over the line does not score a lap", () => {
  const t = new LapTracker(TRACK_LENGTH - 5, null);
  t.update(5, 100);
  t.update(TRACK_LENGTH - 5, 200);
  t.update(5, 300);
  t.update(TRACK_LENGTH - 5, 400);
  assert.equal(t.laps.length, 0);
});

test("lap crossing time is interpolated between frames", () => {
  const t = new LapTracker(TRACK_LENGTH - 10, null);
  t.update(10, 1000); // crossed the line at 500
  assert.equal(Math.round(t.currentLapMs(1000)), 500);
});

test("walls contain a car driven flat out into them", () => {
  const p = trackPoint(300);
  const c = createCar(p.x, p.z, p.heading + 1.2);
  c.vx = Math.sin(c.heading) * 80;
  c.vz = Math.cos(c.heading) * 80;
  for (let i = 0; i < 600; i++) {
    stepCar(c, { ...NO_INPUT, throttle: 1, steer: 1 }, CARS.malabar, PHYSICS_DT);
    assert.ok(Math.abs(c.lateral) <= LATERAL_LIMIT + 0.01);
  }
  assert.ok(c.impact > 20);
});

test("handbrake drift slides and charges nitro; nitro raises top speed", () => {
  const p = trackPoint(400);
  const spec = CARS.worli;
  const c = createCar(p.x, p.z, p.heading);
  c.nitro = 0;
  c.vx = Math.sin(c.heading) * 50;
  c.vz = Math.cos(c.heading) * 50;
  let maxSlip = 0;
  for (let i = 0; i < 60; i++) {
    stepCar(c, { ...NO_INPUT, throttle: 1, steer: -1, handbrake: true }, spec, PHYSICS_DT, false);
    maxSlip = Math.max(maxSlip, Math.abs(c.slip));
  }
  assert.ok(c.drifting && maxSlip > 8, `slip ${maxSlip}`);
  assert.ok(c.nitro > 0.03);
  const { top } = lapWith(spec);
  assert.ok(top > spec.topSpeed, "nitro exceeded base top speed");
});

test("cars push apart and give a tow", () => {
  const a = createCar(0, 0, 0);
  a.vz = a.forward = 60;
  assert.ok(slipstreamFrom(a, [{ x: 0, z: 12, heading: 0, vx: 0, vz: 60 }]) > 0.5);
  assert.equal(slipstreamFrom(a, [{ x: 0, z: -12, heading: 0, vx: 0, vz: 60 }]), 0);
  assert.ok(collideWithCar(a, { x: 1, z: 1, heading: 0, vx: 0, vz: 50 }));
  assert.ok(a.x < 0);
});

test("a keyboard player (on/off keys, slow reactions) can lap every car without getting stuck", () => {
  for (const spec of CAR_LIST) {
    const g = gridSlot(0);
    const c = createCar(g.x, g.z, g.heading);
    const tracker = new LapTracker(c.s, null);
    const queue = [];
    let held = NO_INPUT;
    let owed = 0;
    let hits = 0;
    for (let i = 0; i < 120 / PHYSICS_DT && tracker.laps.length < 2; i++) {
      // 12 key decisions per second, each acted on 80 ms late
      if (i % 10 === 0) {
        const want = autopilot(c, spec, { pace: 0.82 });
        owed += want.steer;
        const key = Math.abs(owed) >= 0.5 ? Math.sign(owed) : 0;
        owed = Math.max(-1, Math.min(1, owed - key));
        queue.push({ ...want, steer: key, brake: want.brake > 0.3 ? 1 : 0 });
        if (queue.length > 1) held = queue.shift()!;
      }
      stepCar(c, held, spec, PHYSICS_DT);
      if (c.impact > 3) hits++;
      c.impact = 0;
      tracker.update(c.s, i * PHYSICS_DT * 1000);
    }
    console.log("keyboard", spec.name, tracker.laps.map((l) => formatLap(l.lapMs)).join(" "), `hits ${hits}`);
    assert.equal(tracker.laps.length, 2, `${spec.name} got stuck`);
    assert.ok(hits < 6, `${spec.name} hit things ${hits} times`);
  }
});
