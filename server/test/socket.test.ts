import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { SignJWT } from "jose";
import { io, type Socket } from "socket.io-client";
import type { ClientEvents, JoinData, RoomSnapshot, ServerEvents } from "@apex/shared";
import { createApp } from "../src/app";

const secret = "test-secret-test-secret";
const car = { carId: "malabar" as const, livery: 0 };
type C = Socket<ServerEvents, ClientEvents>;
type R = { ok: true; data: JoinData } | { ok: false; error: string };

test("lobby flow over real sockets", async (t) => {
  const http = createServer();
  const app = createApp(http, { secret, origins: [], onFinished: async () => {} });
  await new Promise<void>((r) => http.listen(0, r));
  const url = `http://localhost:${(http.address() as AddressInfo).port}`;
  const clients: C[] = [];
  t.after(async () => {
    clients.forEach((c) => c.disconnect());
    await app.close();
  });
  const connect = async (sub: string, tab = "1", key = secret) => {
    const token = await new SignJWT({ name: sub }).setProtectedHeader({ alg: "HS256" }).setSubject(sub).setAudience("socket").setExpirationTime("1m").sign(new TextEncoder().encode(key));
    const c: C = io(url, { transports: ["websocket"], auth: { token, tab }, reconnection: false, forceNew: true });
    clients.push(c);
    await new Promise<void>((res, rej) => {
      c.on("connect", res);
      c.on("connect_error", rej);
    });
    return c;
  };
  const state = (c: C, ok: (r: RoomSnapshot) => boolean) =>
    new Promise<RoomSnapshot>((res) => {
      const h = (r: RoomSnapshot) => ok(r) && (c.off("room:state", h), res(r));
      c.on("room:state", h);
    });

  await assert.rejects(connect("mallory", "1", "some-other-secret-key"), /unauthorized/);

  const a = await connect("asha");
  const b = await connect("bunty");
  const made = await new Promise<R>((r) => a.emit("room:create", { ...car, isPublic: false }, r));
  assert.ok(made.ok);
  const { code } = made.data.room;
  assert.match(code, /^[A-Z2-9]{4}$/);

  const bad = await new Promise<R>((r) => b.emit("room:join", { ...car, code: "????" }, r));
  assert.ok(!bad.ok);
  const joined = await new Promise<R>((r) => b.emit("room:join", { ...car, code: code.toLowerCase() }, r));
  assert.ok(joined.ok && joined.data.room.players.length === 2);

  // Private rooms never show up in quick match
  const q = await connect("chintu");
  const quick = await new Promise<R>((r) => q.emit("room:quick", car, r));
  assert.ok(quick.ok && quick.data.room.code !== code);

  const early = await new Promise<{ ok: boolean }>((r) => a.emit("lobby:start", r));
  assert.equal(early.ok, false);
  const ready = state(a, (r) => r.players.some((p) => p.ready));
  b.emit("lobby:ready", true);
  await ready;
  const counting = state(b, (r) => r.phase === "countdown");
  assert.equal((await new Promise<{ ok: boolean }>((r) => a.emit("lobby:start", r))).ok, true);
  assert.ok((await counting).startAt! > Date.now());
  const cars = await new Promise<unknown[]>((r) => b.once("race:snapshot", r));
  assert.equal(cars.length, 2);

  // Garbage must not crash the server
  b.emit("race:state", ["x"] as never);
  b.emit("room:create", null as never, (() => {}) as never);
  const gone = state(b, (r) => r.players.some((p) => !p.connected));
  a.disconnect();
  assert.equal((await gone).players.find((p) => p.isHost)?.name, "bunty");
});
