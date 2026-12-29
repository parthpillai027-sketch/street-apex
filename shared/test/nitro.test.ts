import test from "node:test";
import assert from "node:assert/strict";
import { CARS, PHYSICS_DT, autopilot, createCar, createRivals, stepCar, stepRivals, trackPoint } from "../src/index";

const steps = (seconds: number) => Math.round(seconds / PHYSICS_DT);

function rolling() {
  const p = trackPoint(1200);
  const c = createCar(p.x, p.z, p.heading);
  const spec = CARS.malabar;
  const drive = (seconds: number, nitro: boolean) => {
    let lit = 0;
    let was = c.nitroOn;
    for (let i = 0; i < steps(seconds); i++) {
      stepCar(c, { ...autopilot(c, spec), throttle: 1, nitro }, spec, PHYSICS_DT);
      if (c.nitroOn && !was) lit++;
      was = c.nitroOn;
    }
    return lit;
  };
  drive(3, false);
  return { c, drive };
}

test("holding nitro on an empty tank does not flicker", () => {
  const { c, drive } = rolling();
  c.nitro = 1;
  assert.equal(drive(4.5, true), 1);
  assert.equal(c.nitroOn, false);
  // The trickle refill is worth one short burst in this time
  assert.ok(drive(12, true) <= 1);
});

test("a tow does not keep nitro burning on an empty tank", () => {
  const { c, drive } = rolling();
  c.nitro = 1;
  c.slipstream = 1;
  assert.equal(drive(5, true), 1);
  assert.equal(c.nitroOn, false);
  assert.ok(c.nitro < 0.25);
});

test("a fresh press lights what is in the tank, and a useful refill relights a held button", () => {
  const { c, drive } = rolling();
  c.nitro = 1;
  drive(4.5, true);
  drive(3, false);
  assert.equal(drive(0.1, true), 1);
  drive(2, true);
  assert.equal(c.nitroOn, false);
  c.nitro = 0.3;
  assert.equal(drive(0.1, true), 1);
});

test("hard rivals use nitro in bursts", () => {
  const rivals = createRivals("hard");
  const me = createCar(0, 0, 0);
  const lit = rivals.map(() => 0);
  const was = rivals.map(() => false);
  for (let i = 1; i <= steps(60); i++) {
    stepRivals(rivals, me, 1e4, i * PHYSICS_DT * 1000, PHYSICS_DT);
    rivals.forEach((r, k) => {
      if (r.car.nitroOn && !was[k]) lit[k]!++;
      was[k] = r.car.nitroOn;
    });
  }
  assert.ok(Math.max(...lit) < 25, `switched on ${lit} times in a minute`);
});
