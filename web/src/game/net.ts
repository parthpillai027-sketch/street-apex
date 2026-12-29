"use client";
import { io, type Socket } from "socket.io-client";
import {
  CARS, FLAG_BRAKE, FLAG_DRIFT, FLAG_NITRO, RemoteBuffer, SNAPSHOT_HZ, projectToTrack,
  type ClientEvents, type JoinData, type RoomSnapshot, type ServerEvents, type SnapshotCar, type TimeOfDay,
} from "@apex/shared";
import { api } from "@/lib/api";
import { ON_VERCEL } from "@/lib/site";
import type { Profile } from "@/lib/api-types";
import { audio } from "./audio";
import { placeOnGrid, rt } from "./runtime";
import { useGame } from "./store";

type S = Socket<ServerEvents, ClientEvents>;
let socket: S | null = null;
/** server clock minus local clock */
let offset = 0;
/** true once this car's position has been reconciled with the server's for the current race */
let resumed = false;
let syncTimer: ReturnType<typeof setInterval> | undefined;
let renewTimer: ReturnType<typeof setTimeout> | undefined;
/** Vercel cuts connections at 300 s. Moving to a new one before that keeps a race seamless. */
let renewing: S | null = null;
const RENEW_MS = 240_000;

/** A per-tab key, so a dropped tab can reclaim its seat and two tabs can race each other. */
function tabKey() {
  let k = sessionStorage.getItem("apex-tab");
  if (!k) sessionStorage.setItem("apex-tab", (k = crypto.randomUUID()));
  return k;
}

export const serverNow = () => Date.now() + offset;

async function syncClock(s: S, rounds: number) {
  let best = Infinity;
  for (let i = 0; i < rounds; i++) {
    const t0 = performance.now();
    const w0 = Date.now();
    const server = await new Promise<number>((res) => s.emit("time:sync", res));
    const rtt = performance.now() - t0;
    if (rtt < best) {
      best = rtt;
      offset = server - (w0 + rtt / 2);
    }
  }
}

function url() {
  // Built for real, the race server shares the page's address; in development it has its own port
  return process.env.NEXT_PUBLIC_SOCKET_URL || (process.env.NODE_ENV === "production" ? location.origin : `${location.protocol}//${location.hostname}:4000`);
}

function open(): S {
  return io(url(), {
    ...(ON_VERCEL ? { path: "/api/races", addTrailingSlash: false } : {}),
    transports: ["websocket"],
    forceNew: true,
    reconnectionDelay: 400,
    reconnectionDelayMax: 2500,
    // Fetched on every attempt, so reconnects always carry a fresh token.
    auth: (cb) => {
      api<{ token: string }>("/api/auth/socket-token", { method: "POST" }).then(
        ({ token }) => cb({ token, tab: tabKey() }),
        () => cb({ token: "", tab: tabKey() }),
      );
    },
  });
}

/** Makes this the connection the game plays over. */
function adopt(s: S) {
  const { set } = useGame.getState();
  socket = s;
  const online = () => {
    set({ netStatus: "online" });
    void syncClock(s, 6);
    clearInterval(syncTimer);
    syncTimer = setInterval(() => s.connected && void syncClock(s, 3), 10_000);
    renewLater(s, RENEW_MS);
  };
  if (s.connected) online();
  s.on("connect", () => {
    online();
    const { room } = useGame.getState();
    if (room) void rejoin(room.code);
  });
  s.on("disconnect", (reason) => {
    // Expected: the seat is moving to the new connection
    if (s === renewing) return;
    set({ netStatus: reason === "io client disconnect" ? "offline" : "reconnecting" });
  });
  s.on("room:state", onRoom);
  s.on("race:snapshot", onSnapshot);
}

function renewLater(s: S, ms: number) {
  clearTimeout(renewTimer);
  if (ON_VERCEL) renewTimer = setTimeout(() => void renew(s), ms);
}
/** Opens a second connection, takes our seat over on it, and only then lets go of the first. */
async function renew(old: S) {
  const code = useGame.getState().room?.code;
  if (old !== socket || !old.connected) return;
  if (!code) return disconnect();
  renewing = old;
  const next = open();
  const res = await new Promise<Res | null>((done) => {
    const timer = setTimeout(() => done(null), 8000);
    next.on("connect", () =>
      next.emit("room:join", { ...carArgs(), code }, (r) => {
        clearTimeout(timer);
        done(r);
      }),
    );
  });
  renewing = null;
  next.removeAllListeners();
  // The server closes the old connection as the seat moves, and the game may have reconnected or left by itself since
  const stillHere = useGame.getState().room?.code === code && (socket === old || !socket?.connected);
  if (!res?.ok || !stillHere) {
    next.disconnect();
    if (socket === old && old.connected) renewLater(old, 10_000);
    else if (socket === old && useGame.getState().room) {
      useGame.getState().set({ netStatus: "reconnecting" });
      old.connect();
    }
    return;
  }
  retire(old);
  adopt(next);
  enter(res);
}
function retire(s: S) {
  s.removeAllListeners();
  s.disconnect();
}

export async function connect(): Promise<void> {
  if (socket?.connected) return;
  const { set } = useGame.getState();
  set({ netStatus: "connecting" });
  if (!socket) adopt(open());
  else socket.connect();

  const s = socket!;
  await new Promise<void>((res, rej) => {
    const done = (e?: Error) => {
      clearTimeout(timer);
      s.off("connect", ok);
      s.off("connect_error", bad);
      if (e) rej(e);
      else res();
    };
    const ok = () => done();
    const bad = (e: Error) => {
      if (e.message === "unauthorized") {
        disconnect();
        done(new Error("Your session expired. Pick a driver name again."));
      }
    };
    const timer = setTimeout(() => {
      disconnect();
      done(new Error("The race server is not answering. Try again in a moment."));
    }, 7000);
    s.on("connect", ok);
    s.on("connect_error", bad);
  });
}

export function disconnect() {
  clearInterval(syncTimer);
  clearTimeout(renewTimer);
  socket?.removeAllListeners();
  socket?.disconnect();
  socket = null;
  useGame.getState().set({ netStatus: "offline", room: null, playerId: null });
}

const carArgs = () => {
  const { carId, livery } = useGame.getState();
  return { carId, livery };
};

type Res = { ok: true; data: JoinData } | { ok: false; error: string };
function enter(r: Res) {
  if (!r.ok) throw new Error(r.error);
  useGame.getState().set({ playerId: r.data.playerId });
  onRoom(r.data.room);
}
async function joinWith(send: (s: S, ack: (r: Res) => void) => void) {
  await connect();
  enter(await new Promise<Res>((res, rej) => {
    const t = setTimeout(() => rej(new Error("The race server took too long to answer.")), 6000);
    send(socket!, (r) => {
      clearTimeout(t);
      res(r);
    });
  }));
}
export const createRoom = (isPublic: boolean) => joinWith((s, ack) => s.emit("room:create", { ...carArgs(), isPublic }, ack));
export const joinRoom = (code: string) => joinWith((s, ack) => s.emit("room:join", { ...carArgs(), code }, ack));
export const quickMatch = () => joinWith((s, ack) => s.emit("room:quick", carArgs(), ack));

async function rejoin(code: string) {
  try {
    await joinRoom(code);
  } catch {
    const g = useGame.getState();
    g.set({ room: null, playerId: null, screen: "multiplayer" });
    g.toast("That room closed while you were away.", "bad");
  }
}

export function leaveRoom() {
  socket?.emit("room:leave");
  // An open connection keeps a server copy running, which counts against a free plan
  if (ON_VERCEL) disconnect();
  rt.live = false;
  rt.remotes.clear();
  useGame.getState().set({ room: null, playerId: null, paused: false });
}
export const sendCar = () => socket?.emit("lobby:car", carArgs());
export const sendReady = (ready: boolean) => socket?.emit("lobby:ready", ready);
export const sendTime = (t: TimeOfDay) => socket?.emit("lobby:time", t);
export const sendReturn = () => socket?.emit("lobby:return");
export const startRace = () =>
  new Promise<void>((res, rej) => socket?.emit("lobby:start", (r) => (r.ok ? res() : rej(new Error(r.error)))));

function onRoom(room: RoomSnapshot) {
  const g = useGame.getState();
  const prev = g.room;
  g.set({ room, timeOfDay: room.timeOfDay });
  const me = room.players.find((p) => p.id === useGame.getState().playerId);
  if (!me) return;

  const starting = (room.phase === "countdown" || room.phase === "racing") && (g.screen !== "race" || prev?.startAt !== room.startAt);
  if (starting) {
    placeOnGrid(CARS[me.carId], me.slot, true);
    rt.live = true;
    resumed = false;
    rt.best = null;
    rt.remotes.clear();
    g.set({ screen: "race", paused: false });
  }
  if (room.phase === "countdown" || room.phase === "racing") {
    for (const p of room.players) {
      if (p.id !== me.id && !rt.remotes.has(p.slot)) rt.remotes.set(p.slot, { slot: p.slot, buffer: new RemoteBuffer(), view: null, info: null });
    }
    for (const slot of rt.remotes.keys()) if (!room.players.some((p) => p.slot === slot)) rt.remotes.delete(slot);
  }
  if (room.phase === "results" && prev?.phase !== "results") {
    rt.live = false;
    audio.fanfare();
    g.set({ screen: "podium", paused: false });
    // The race is written to the database just after this message; give it a moment, then refresh career totals.
    setTimeout(() => void api<{ user: Profile | null }>("/api/auth/me").then((r) => r.user && g.set({ profile: r.user }), () => {}), 900);
  }
  if (room.phase === "lobby" && (g.screen === "podium" || g.screen === "race")) {
    rt.live = false;
    g.set({ screen: "multiplayer" });
  }
}

function onSnapshot(cars: SnapshotCar[]) {
  for (const c of cars) {
    if (c.slot === rt.slot) {
      rt.position = c.position;
      // Back after a dropped connection or reload: pick up where the server last saw this car.
      if (!resumed && c.p && c.dist - rt.tracker.dist > 60) {
        const [, x, z, heading, vx, vz] = c.p;
        Object.assign(rt.car, { x, z, heading, vx, vz, trackIndex: projectToTrack(x, z).index });
        rt.tracker.resume(c.dist, rt.clock);
        rt.prev = { x, z, heading };
      }
      resumed = true;
      continue;
    }
    const r = rt.remotes.get(c.slot);
    if (!r) continue;
    r.info = c;
    if (c.p) r.buffer.push(c.p);
  }
}

let lastSend = 0;
/** Called every frame while racing; throttles itself. */
export function sendState() {
  const now = performance.now();
  if (!socket?.connected || now - lastSend < 1000 / SNAPSHOT_HZ - 4) return;
  lastSend = now;
  const c = rt.car;
  const r = (v: number, k: number) => Math.round(v * k) / k;
  socket.volatile.emit("race:state", [
    Math.round(serverNow()), r(c.x, 100), r(c.z, 100), r(c.heading, 1000), r(c.vx, 100), r(c.vz, 100), r(c.steer, 100),
    (c.nitroOn ? FLAG_NITRO : 0) | (c.drifting ? FLAG_DRIFT : 0) | (c.braking ? FLAG_BRAKE : 0),
  ]);
}

/** Remote pose, or its grid slot until the first packet lands. */
export function remotePose(slot: number) {
  const r = rt.remotes.get(slot);
  if (!r) return null;
  r.view = r.buffer.sample(serverNow());
  return r.view;
}
