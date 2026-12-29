import test from "node:test";
import assert from "node:assert/strict";
import { CARS, PHYSICS_DT, RemoteBuffer, autopilot, createCar, stepCar, trackPoint, wrapAngle, type CarPacket } from "../src/index";

/** Records a real lap, replays it as 20 Hz packets over a bad network, and compares what is drawn with the truth. */
function replay(jitterMs: number, loss: number) {
  const p = trackPoint(1200);
  const spec = CARS.malabar;
  const c = createCar(p.x, p.z, p.heading);
  const truth: { x: number; z: number; h: number }[] = [];
  const packets: { at: number; p: CarPacket }[] = [];
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let f = 0; f < 120 * 30; f++) {
    stepCar(c, autopilot(c, spec, { pace: 0.92 }), spec, PHYSICS_DT);
    truth.push({ x: c.x, z: c.z, h: c.heading });
    const t = f * PHYSICS_DT * 1000;
    if (f % 6 === 0 && rand() >= loss) packets.push({ at: t + 45 + rand() * jitterMs, p: [Math.round(t), c.x, c.z, c.heading, c.vx, c.vz, c.steer, 0] });
  }
  packets.sort((a, b) => a.at - b.at);
  const buf = new RemoteBuffer();
  const errors: number[] = [];
  let jump = 0;
  let last: { x: number; z: number } | null = null;
  for (let f = 600; f < truth.length; f += 2) {
    const t = f * PHYSICS_DT * 1000;
    while (packets[0] && packets[0].at <= t) buf.push(packets.shift()!.p);
    const v = buf.sample(t)!;
    const want = truth[f]!;
    errors.push(Math.hypot(v.x - want.x, v.z - want.z));
    assert.ok(Math.abs(wrapAngle(v.heading - want.h)) < 0.25);
    if (last) {
      const real = Math.hypot(want.x - truth[f - 2]!.x, want.z - truth[f - 2]!.z);
      jump = Math.max(jump, Math.abs(Math.hypot(v.x - last.x, v.z - last.z) - real));
    }
    last = v;
  }
  errors.sort((a, b) => a - b);
  return { median: errors[errors.length >> 1]!, p99: errors[Math.floor(errors.length * 0.99)]!, jump };
}

test("remote cars are drawn where they are, on a normal connection", () => {
  const r = replay(20, 0);
  console.log("good network", r);
  assert.ok(r.median < 0.25 && r.p99 < 1 && r.jump < 0.6);
});
test("jitter and 10% packet loss stay tolerable", () => {
  const r = replay(70, 0.1);
  console.log("bad network", r);
  assert.ok(r.median < 0.5 && r.p99 < 3);
});
