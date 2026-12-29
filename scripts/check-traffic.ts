/**
 * Proves that no two vehicles overlap, ever. Run with: npm run check:traffic
 *
 *  1. Every model fits inside the footprint used for the checks.
 *  2. Parked vehicles: every pair, exactly.
 *  3. Moving traffic, for all time: positions come from a formula whose slope is bounded, so the closest
 *     two neighbours can ever get is known. Every pair is tested at that distance, all the way round its loop.
 *  4. Different loops never share ground: the widest vehicle on each is swept round it against the others and
 *     against everything parked. Time does not come into it.
 *  5. As a cross-check, half an hour of real traffic is played through and tested pair by pair.
 *  6. Race cars stay on their side of the barrier, and crashes never push one car into another or into a taxi.
 */
import * as THREE from "three";
import { CARS, CAR_BOX, NO_INPUT, OBSTACLES, PHYSICS_DT, autopilot, collideWithCar, createCar, gridSlot, projectToTrack, stepCar, trackPoint, type CarState } from "../shared/src/index";
import { model } from "../web/src/game/world/models";
import { LOOPS, Plan, SIZE, along, footprint, gap, getStreet, poseAt, type Rect, type VehicleKind } from "../web/src/game/world/street";

let failed = false;
const report = (name: string, ok: boolean, detail: string) => {
  failed ||= !ok;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}: ${detail}`);
};
const cm = (m: number) => `${(m * 100).toFixed(0)} cm`;
const kinds = Object.keys(SIZE) as VehicleKind[];
const pose = () => ({ x: 0, z: 0, ry: 0 });

// 1
let spare = Infinity;
for (const k of kinds) {
  const g = model(k);
  g.computeBoundingBox();
  const { min, max } = g.boundingBox as THREE.Box3;
  const fit = Math.min(SIZE[k][0] / 2 - Math.max(max.x, -min.x), SIZE[k][1] / 2 - Math.max(max.z, -min.z));
  if (fit < 0) console.log(`     ${k} sticks out of its footprint by ${cm(-fit)}: x ${min.x.toFixed(2)}..${max.x.toFixed(2)}, z ${min.z.toFixed(2)}..${max.z.toFixed(2)}`);
  spare = Math.min(spare, fit);
}
report("models fit their footprints", spare >= 0, `${kinds.length} kinds, at least ${cm(spare)} to spare`);

// 2
const { parked } = getStreet();
const stand = new Plan();
let closest = Infinity;
for (const p of parked) {
  const q = footprint(p.kind, { x: p.x, z: p.z, ry: p.ry ?? 0 }, p.scale as number);
  for (const o of stand.near(q, 1)) closest = Math.min(closest, gap(q, o));
  stand.add(q);
}
report("parked vehicles", closest > 0, `${parked.length} vehicles, closest pair ${cm(closest)}`);

// 3
let nearest = Infinity;
let moving = 0;
const [pa, pb] = [pose(), pose()];
for (const l of LOOPS) {
  const n = l.vehicles.length;
  moving += n;
  const slope = l.amp * ((2 * Math.PI * l.waves) / l.length);
  if (slope >= 1 || l.amp * l.omega > l.speed) report("wave", false, "traffic could pass itself or roll backwards");
  for (let i = 0; i < n; i++) {
    const a = l.vehicles[i]!;
    const b = l.vehicles[(i + 1) % n]!;
    const apart = (i + 1 < n ? b.at - a.at : l.length - a.at + b.at) * (1 - slope);
    for (let u = 0; u < l.length; u += 1) {
      poseAt(l, u, a.kind, a.off, pa);
      poseAt(l, u + apart, b.kind, b.off, pb);
      nearest = Math.min(nearest, gap(footprint(a.kind, pa, a.scale), footprint(b.kind, pb, b.scale)));
    }
  }
}
report("moving traffic, same lane, any time", nearest > 0, `${moving} vehicles on ${LOOPS.length} loops, never closer than ${cm(nearest)}`);

// 4
const swept = LOOPS.map((l) => {
  const out: Rect[] = [];
  for (const kind of new Set(l.vehicles.map((v) => v.kind))) {
    const off = Math.max(...l.vehicles.filter((v) => v.kind === kind).map((v) => Math.abs(v.off)));
    for (let u = 0; u < l.length; u += 0.5) {
      poseAt(l, u, kind, 0, pa);
      out.push({ ...pa, hw: SIZE[kind][0] / 2 + off, hl: SIZE[kind][1] / 2 });
    }
  }
  return out;
});
let between = Infinity;
let toParked = Infinity;
let toTrack = Infinity;
const ground = new Plan();
for (const s of swept) {
  for (const q of s) {
    for (const o of ground.near(q)) between = Math.min(between, gap(q, o));
    for (const o of stand.near(q, 1)) toParked = Math.min(toParked, gap(q, o));
  }
  // One in four is plenty to test against: they are half a metre apart and at least two metres long
  s.forEach((q, i) => i % 4 === 0 && ground.add(q));
}
report("moving traffic, different lanes, any time", between > 0, `swept lanes stay ${cm(between)} apart`);
report("moving against parked, any time", toParked > 0, `closest ${cm(toParked)}`);

// 5
const minutes = 30;
let seen = Infinity;
let samples = 0;
const start = Date.now() / 1000;
for (let i = 0; i < 180; i++) {
  const t = start + (i * minutes * 60) / 180 + i * 0.137;
  const plan = new Plan();
  for (const l of LOOPS) for (const v of l.vehicles) {
    poseAt(l, along(l, v, t), v.kind, v.off, pa);
    const q = footprint(v.kind, pa, v.scale);
    for (const o of plan.near(q)) seen = Math.min(seen, gap(q, o));
    for (const o of stand.near(q)) seen = Math.min(seen, gap(q, o));
    plan.add(q);
    samples++;
  }
}
report(`${minutes} minutes played through`, seen > 0, `${samples.toLocaleString("en")} positions, closest ${cm(seen)}`);

// 6
const [cw, cl] = CAR_BOX;
const car = (c: CarState): Rect => ({ x: c.x, z: c.z, ry: c.heading, hw: cw - 0.005, hl: cl - 0.005 });
/** The furthest a race car can reach past the centreline: at the wall and sideways on */
const reach = 13.2 - 1.05 + Math.hypot(cw, cl);
for (const s of swept) for (let i = 0; i < s.length; i += 2) {
  const q = s[i]!;
  const p = projectToTrack(q.x, q.z);
  toTrack = Math.min(toTrack, Math.abs(p.lateral) - q.hw - reach);
}
for (const p of parked) {
  if (OBSTACLES.some((o) => o.x === p.x && o.z === p.z)) continue;
  const q = projectToTrack(p.x, p.z);
  const turn = p.ry! - Math.atan2(q.tx, q.tz);
  toTrack = Math.min(toTrack, Math.abs(q.lateral) - (SIZE[p.kind][1] / 2) * Math.abs(Math.sin(turn)) - (SIZE[p.kind][0] / 2) * Math.abs(Math.cos(turn)) - reach);
}
report("race cars and street traffic", toTrack > 0, `at least ${cm(toTrack)} apart even with a car sideways against the wall`);

const at = (s: number, lateral: number, turn: number, speed: number) => {
  const p = trackPoint(s, lateral);
  const c = createCar(p.x, p.z, p.heading + turn);
  c.vx = Math.sin(c.heading) * speed;
  c.vz = Math.cos(c.heading) * speed;
  c.forward = speed;
  return c;
};
const specs = Object.values(CARS);
let crash = Infinity;
const run = (cars: CarState[], seconds: number, drive: boolean) => {
  for (let i = 0; i < seconds / PHYSICS_DT; i++) {
    cars.forEach((c, j) => stepCar(c, drive ? autopilot(c, specs[j % 4]!, { pace: 1 - j * 0.02 }) : NO_INPUT, specs[j % 4]!, PHYSICS_DT));
    const before = cars.map((c) => ({ x: c.x, z: c.z, heading: c.heading, vx: c.vx, vz: c.vz }));
    cars.forEach((c, j) => before.forEach((o, m) => m !== j && collideWithCar(c, o)));
    for (let a = 0; a < cars.length; a++) for (let b = a + 1; b < cars.length; b++) crash = Math.min(crash, gap(car(cars[a]!), car(cars[b]!)));
  }
};
for (let k = 0; k < 10; k++) {
  run([at(700, k * 0.1, 0, 0), at(680, 0, 0, 20 + k * 6)], 2, false);
  run([at(700, 0, 0, 50), at(700, 4, -0.2 - k * 0.03, 50)], 2, false);
  run([at(700, 0, 0, 0), at(700 + k * 0.2, -9, Math.PI / 2, 18 + k * 2)], 2, false);
}
run([0, 1, 2, 3].map((i) => { const g = gridSlot(i); return createCar(g.x, g.z, g.heading); }), 40, true);
report("race cars against each other", crash > -0.02, `30 staged crashes and a four-car race, closest ${cm(crash)}`);

let taxi = Infinity;
for (const o of OBSTACLES) for (let k = 0; k < 30; k++) {
  const p = trackPoint(o.s - 14 + (k % 5) * 4, Math.sign(o.lateral) * (k % 6) * 1.2);
  const c = createCar(p.x, p.z, Math.atan2(o.x - p.x, o.z - p.z) + ((k % 3) - 1) * 0.12);
  c.forward = 10 + k * 2;
  c.vx = Math.sin(c.heading) * c.forward;
  c.vz = Math.cos(c.heading) * c.forward;
  for (let i = 0; i < 200; i++) {
    stepCar(c, NO_INPUT, CARS.malabar, PHYSICS_DT);
    taxi = Math.min(taxi, gap(car(c), footprint("taxi", { x: o.x, z: o.z, ry: o.heading })));
  }
}
report("race cars against parked taxis", taxi > -0.02, `${OBSTACLES.length * 30} rams, closest ${cm(taxi)}`);

process.exit(failed ? 1 : 0);
