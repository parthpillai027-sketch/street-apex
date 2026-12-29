import test from "node:test";
import assert from "node:assert/strict";
import { CARS, PHYSICS_DT, RACE_LAPS, autopilot, createCar, gridSlot, lapProblem, stepCar, trackPoint, type CarId, type CarPacket } from "@apex/shared";
import { FINISH_WINDOW_MS, REJOIN_GRACE_MS, Room, type FinishedRace, type Player } from "../src/room";

const T0 = 1_000_000;
function setup(cars: CarId[]) {
  const done: FinishedRace[] = [];
  const room = new Room("TEST", false, { changed: () => {}, finished: (r) => done.push(r) });
  const players = cars.map((carId, i) => room.join({ id: `p${i}`, userId: `u${i}`, key: `k${i}`, name: `P${i}`, conn: `c${i}`, carId, livery: 0 }) as Player);
  players.slice(1).forEach((p) => room.setReady(p, true));
  return { room, players, done };
}
let rejectedAfterFinish = 0;
/** Drives every player with the autopilot and reports at 20 Hz until the race ends. */
function race(room: Room, players: Player[], paces: number[], until = 260) {
  const sims = players.map((p) => {
    const g = gridSlot(p.slot);
    return createCar(g.x, g.z, g.heading);
  });
  const start = room.startAt!;
  for (let f = 0; f < until * 120 && room.phase !== "results"; f++) {
    const now = start + f * PHYSICS_DT * 1000;
    sims.forEach((c, i) => paces[i]! > 0 && stepCar(c, autopilot(c, CARS[players[i]!.carId], { pace: paces[i]! }), CARS[players[i]!.carId], PHYSICS_DT));
    if (f % 6 === 0) {
      sims.forEach((c, i) => {
        if (paces[i]! <= 0) return;
        const finished = players[i]!.run?.finishMs != null;
        const ok = room.report(players[i]!, [now, c.x, c.z, c.heading, c.vx, c.vz, c.steer, 0], now);
        if (finished && !ok) rejectedAfterFinish++;
      });
      room.tick(now);
    }
  }
}

test("a full race: order, times and lap records come out right", () => {
  const { room, players, done } = setup(["malabar", "colaba", "worli"]);
  assert.equal(room.start(players[0]!, T0), null);
  race(room, players, [0.8, 0.92, 0.7]);
  assert.equal(room.phase, "results");
  assert.equal(rejectedAfterFinish, 0, "cars keep moving on rivals' screens after the flag");
  const r = done[0]!;
  assert.deepEqual(r.entries.map((e) => e.name), ["P1", "P0", "P2"]);
  for (const e of r.entries) {
    assert.equal(e.dnf, false);
    assert.equal(e.laps.length, RACE_LAPS);
    assert.equal(e.laps.reduce((a, l) => a + l.lapMs, 0), e.totalMs);
    for (const l of e.laps) assert.equal(lapProblem(l.lapMs, l.sectors), null);
  }
  assert.equal(room.players.length, 3);
  room.returnToLobby(players[0]!);
  assert.equal(room.phase, "lobby");
});

test("start rules: host only, enough drivers, everyone ready", () => {
  const { room, players } = setup(["malabar", "bandra"]);
  assert.match(room.start(players[1]!, T0)!, /host/);
  room.setReady(players[1]!, false);
  assert.match(room.start(players[0]!, T0)!, /ready/);
  assert.match(setup(["malabar"]).room.start({ id: "p0" } as Player, T0)!, /at least/);
});

test("teleports, jump starts and off-track positions are ignored", () => {
  const { room, players } = setup(["malabar", "bandra"]);
  room.start(players[0]!, T0);
  const start = room.startAt!;
  const at = (s: number, t: number, lateral = 0): CarPacket => {
    const p = trackPoint(s, lateral);
    return [t, p.x, p.z, p.heading, 0, 0, 0, 0];
  };
  assert.equal(room.report(players[0]!, at(60, start - 500), start - 500), false, "jump start");
  room.tick(start);
  assert.equal(room.report(players[0]!, at(900, start + 1000), start + 1000), false, "teleport");
  assert.equal(room.report(players[0]!, at(20, start + 1000, 60), start + 1000), false, "off track");
  assert.equal(room.report(players[0]!, at(20, start + 1000), start + 1000), true, "honest move");
  assert.equal(room.report(players[0]!, at(25, start + 900), start + 1050), false, "stale packet");
});

test("the race closes on stragglers after the finish window", () => {
  const { room, players, done } = setup(["colaba", "bandra"]);
  room.start(players[0]!, T0);
  race(room, players, [0.92, 0]);
  const [a, b] = done[0]!.entries;
  assert.equal(a!.name, "P0");
  assert.equal(b!.dnf, true);
  assert.ok(done[0]!.finishedAt - room.startAt! >= a!.totalMs! + FINISH_WINDOW_MS - 100);
});

test("a dropped player can reclaim the seat, then loses it after the grace period", () => {
  const { room, players } = setup(["malabar", "bandra"]);
  room.start(players[0]!, T0);
  const now = room.startAt! + 1000;
  room.tick(now);
  room.drop(players[0]!, now);
  assert.equal(room.snapshot().players.find((p) => p.isHost)?.id, "p1", "host passes on");
  const back = room.join({ id: "new", userId: "u0", key: "k0", name: "P0", conn: "c0", carId: "malabar", livery: 0 }) as Player;
  assert.equal(back, players[0]);
  assert.equal(typeof room.join({ id: "x", userId: "u9", key: "k9", name: "late", conn: "c9", carId: "malabar", livery: 0 }), "string");
  room.drop(players[0]!, now);
  room.tick(now + REJOIN_GRACE_MS + 1);
  assert.equal(players[0]!.run!.retired, true);
});
