import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { SignJWT } from "jose";
import { io, type Socket } from "socket.io-client";
import { CARS, PHYSICS_DT, autopilot, createCar, gridSlot, stepCar, type ClientEvents, type JoinData, type RoomSnapshot, type ServerEvents, type SnapshotCar } from "@apex/shared";
import { createApp } from "../src/app";
import { LEASE_MS, type Checkpoint, type Link } from "../src/link";

const secret = "test-secret-test-secret";
const car = { carId: "malabar" as const, livery: 0 };
type C = Socket<ServerEvents, ClientEvents>;
type R = { ok: true; data: JoinData } | { ok: false; error: string };
type Row = { owner: string | null; beat: number; isPublic: boolean; c: Checkpoint | null };

/** Stands in for the database: same rules, plus copies that can be cut off. */
function hub() {
  const rows = new Map<string, Row>();
  const ears = new Map<string, (m: unknown) => void>();
  const dead = new Set<string>();
  const copy = <T>(v: T) => JSON.parse(JSON.stringify(v)) as T;
  const live = (r: Row) => r.owner !== null && Date.now() - r.beat < LEASE_MS;
  const link = (id: string): Link => {
    const db = async <T>(fn: () => T): Promise<T> => {
      await new Promise((r) => setTimeout(r, 2));
      if (dead.has(id)) throw new Error(`${id} is cut off`);
      return fn();
    };
    const mine = (code: string) => (rows.get(code)?.owner === id ? rows.get(code)! : null);
    return {
      id,
      create: (code, isPublic) => db(() => !rows.has(code) && !!rows.set(code, { owner: id, beat: Date.now(), isPublic, c: null })),
      claim: (code) => db(() => {
        const r = rows.get(code);
        if (!r?.c || live(r)) return null;
        Object.assign(r, { owner: id, beat: Date.now() });
        return copy(r.c.state);
      }),
      owner: (code) => db(() => {
        const r = rows.get(code);
        return r && (live(r) ? r.owner : null);
      }),
      open: () => db(() => [...rows].filter(([, r]) => r.isPublic && live(r) && r.c?.joinable).map(([code]) => code)),
      save: (code, c) => {
        const kept = copy(c);
        return db(() => !!mine(code) && !!Object.assign(mine(code)!, { beat: Date.now(), c: kept }));
      },
      release: (code, c) => {
        const kept = copy(c);
        return db(() => void (mine(code) && Object.assign(mine(code)!, { owner: null, c: kept })));
      },
      remove: (code) => db(() => void (mine(code) && rows.delete(code))),
      send: (to, msg) => {
        const m = copy(msg);
        void db(() => !dead.has(to) && ears.get(to)?.(m)).catch(() => {});
      },
      listen: (fn) => void ears.set(id, fn),
      close: async () => {},
    };
  };
  return { rows, dead, link };
}

async function setup(t: TestContext, names: string[]) {
  const h = hub();
  const finished: string[][] = [];
  const copies = new Map<string, { url: string; app: ReturnType<typeof createApp> }>();
  for (const id of names) {
    const http = createServer();
    const app = createApp(http, { secret, origins: [], link: h.link(id), onFinished: async (r) => void finished.push(r.entries.map((e) => e.name)) });
    await new Promise<void>((r) => http.listen(0, r));
    copies.set(id, { app, url: `http://localhost:${(http.address() as AddressInfo).port}` });
  }
  const clients: C[] = [];
  t.after(async () => {
    clients.forEach((c) => c.disconnect());
    await Promise.all([...copies.values()].map((c) => c.app.close()));
  });
  const connect = async (sub: string, at: string) => {
    const token = await new SignJWT({ name: sub }).setProtectedHeader({ alg: "HS256" }).setSubject(sub).setAudience("socket").setExpirationTime("5m").sign(new TextEncoder().encode(secret));
    const c: C = io(copies.get(at)!.url, { transports: ["websocket"], auth: { token, tab: "1" }, reconnection: false, forceNew: true });
    clients.push(c);
    await new Promise<void>((res, rej) => void c.on("connect", res).on("connect_error", rej));
    return c;
  };
  return { ...h, copies, connect, finished };
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const join = async (c: C, code: string) => {
  const r = await new Promise<R>((res) => c.emit("room:join", { ...car, code }, res));
  assert.ok(r.ok, r.ok ? "" : r.error);
  return r.data;
};
const state = (c: C, ok: (r: RoomSnapshot) => boolean) =>
  new Promise<RoomSnapshot>((res, rej) => {
    const timer = setTimeout(() => rej(new Error("state never came")), 9000);
    const h = (r: RoomSnapshot) => ok(r) && (clearTimeout(timer), c.off("room:state", h), res(r));
    c.on("room:state", h);
  });
const cars = (c: C, ok: (r: SnapshotCar[]) => boolean) =>
  new Promise<SnapshotCar[]>((res, rej) => {
    const timer = setTimeout(() => rej(new Error("cars never came")), 9000);
    const h = (r: SnapshotCar[]) => ok(r) && (clearTimeout(timer), c.off("race:snapshot", h), res(r));
    c.on("race:snapshot", h);
  });
/** Drives a car for real, sending what the browser would. Swap `to` to carry on over another connection. */
function drive(c: C, slot: number, startAt: number) {
  const g = gridSlot(slot);
  const body = createCar(g.x, g.z, g.heading);
  const d = { to: c, stop: () => clearInterval(timer) };
  let t = startAt;
  const timer = setInterval(() => {
    for (; t < Date.now(); t += PHYSICS_DT * 1000) stepCar(body, autopilot(body, CARS.malabar, { pace: 0.8 }), CARS.malabar, PHYSICS_DT);
    d.to.emit("race:state", [Date.now(), body.x, body.z, body.heading, body.vx, body.vz, body.steer, 0]);
  }, 50);
  return d;
}
/** Two drivers on different copies, racing. */
async function racing(s: Awaited<ReturnType<typeof setup>>, at: [string, string]) {
  const a = await s.connect("asha", at[0]);
  const b = await s.connect("bunty", at[1]);
  const made = await new Promise<R>((r) => a.emit("room:create", { ...car, isPublic: true }, r));
  assert.ok(made.ok);
  const { code } = made.data.room;
  assert.equal((await join(b, code)).room.players.length, 2);
  const ready = state(a, (r) => r.players.some((p) => p.ready));
  b.emit("lobby:ready", true);
  await ready;
  const seen = state(b, (r) => r.phase === "countdown");
  const go = await new Promise<{ ok: boolean }>((r) => a.emit("lobby:start", r));
  assert.ok(go.ok);
  const startAt = (await seen).startAt!;
  return { a, b, code, startAt, da: drive(a, 0, startAt), db: drive(b, 1, startAt) };
}

test("players on different copies share a lobby, quick match and a race", async (t) => {
  const s = await setup(t, ["one", "two"]);
  const r = await racing(s, ["one", "two"]);
  t.after(() => (r.da.stop(), r.db.stop()));
  // Both cars move on both screens
  const moving = (x: SnapshotCar[]) => x.length === 2 && x.every((c) => c.dist > 40);
  await Promise.all([cars(r.a, moving), cars(r.b, moving)]);
  assert.equal(s.copies.get("one")!.app.rooms.size + s.copies.get("two")!.app.rooms.size, 1, "one copy runs the room");

  const q1 = await s.connect("chintu", "one");
  const q2 = await s.connect("dolly", "two");
  const quick = (c: C) => new Promise<R>((res) => c.emit("room:quick", car, res));
  const m1 = await quick(q1);
  await wait(200);
  const m2 = await quick(q2);
  assert.ok(m1.ok && m2.ok && m1.data.room.code === m2.data.room.code && m2.data.room.players.length === 2);
  assert.notEqual(m1.data.room.code, r.code, "a race that has begun is not offered");

  // Leaving from the other copy is seen here
  const alone = state(q1, (x) => x.players.length === 1);
  q2.emit("room:leave");
  await alone;
});

test("the copy running a race dies: the race goes on", async (t) => {
  const s = await setup(t, ["one", "two", "three"]);
  const r = await racing(s, ["one", "two"]);
  t.after(() => (r.da.stop(), r.db.stop()));
  const before = await cars(r.b, (x) => x.every((c) => c.dist > 40));
  await wait(1100);
  s.dead.add("one");
  const dropped = state(r.b, (x) => x.players.some((p) => p.name === "asha" && !p.connected));
  r.a.disconnect();
  const a2 = await s.connect("asha", "three");
  // The browser tries for up to six seconds
  const back = await join(a2, r.code).catch(() => join(a2, r.code));
  assert.equal(back.room.phase, "racing");
  assert.equal(back.room.startAt, r.startAt);
  r.da.to = a2;
  await dropped.catch(() => {});
  const after = await cars(a2, (x) => x.length === 2 && x.every((c) => c.dist > before.find((y) => y.slot === c.slot)!.dist + 100));
  assert.equal(after.length, 2);
});

test("swapping connections mid-race never shows the driver as gone", async (t) => {
  const s = await setup(t, ["one", "two"]);
  const r = await racing(s, ["one", "one"]);
  t.after(() => (r.da.stop(), r.db.stop()));
  await cars(r.b, (x) => x.every((c) => c.dist > 40));
  let gone = false;
  r.b.on("room:state", (x) => (gone ||= x.players.some((p) => !p.connected)));
  // Every connection moves over, one after the other, as when they reach their time limit
  const a2 = await s.connect("asha", "two");
  const seat = await join(a2, r.code);
  r.da.to = a2;
  r.a.disconnect();
  a2.on("room:state", (x) => (gone ||= x.players.some((p) => !p.connected)));
  const b2 = await s.connect("bunty", "two");
  await join(b2, r.code);
  r.db.to = b2;
  r.b.disconnect();
  const d = (await cars(a2, (x) => x.length === 2)).map((c) => c.dist);
  await cars(b2, (x) => x.every((c, i) => c.dist > d[i]! + 60));
  assert.equal(gone, false);
  assert.ok(seat.playerId);
  assert.equal(s.copies.get("one")!.app.rooms.size, 0, "the room moved with its players");
  assert.equal(s.copies.get("two")!.app.rooms.size, 1);
});

test("everyone drops at once and comes back to another copy", async (t) => {
  const s = await setup(t, ["one", "two"]);
  const r = await racing(s, ["one", "one"]);
  t.after(() => (r.da.stop(), r.db.stop()));
  await cars(r.b, (x) => x.every((c) => c.dist > 40));
  r.a.disconnect();
  r.b.disconnect();
  await wait(300);
  const [a2, b2] = await Promise.all([s.connect("asha", "two"), s.connect("bunty", "two")]);
  const [x, y] = await Promise.all([join(a2, r.code), join(b2, r.code)]);
  assert.ok(x.room.phase === "racing" && y.room.phase === "racing");
  r.da.to = a2;
  r.db.to = b2;
  const all = await cars(a2, (z) => z.length === 2 && z.every((c) => c.dist > 100));
  assert.ok(all);
});
