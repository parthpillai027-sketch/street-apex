import { randomInt, randomUUID } from "node:crypto";
import type { Server as HttpServer } from "node:http";
import { jwtVerify } from "jose";
import { Server, type Socket } from "socket.io";
import {
  ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH, SNAPSHOT_HZ, isCarId, isLivery, isTimeOfDay,
  type Ack, type CarPacket, type ClientEvents, type JoinArgs, type JoinData, type RoomSnapshot, type ServerEvents, type SnapshotCar, type TimeOfDay,
} from "@apex/shared";
import type { Link } from "./link";
import { Room, type FinishedRace, type RoomState, type Seat } from "./room";

interface SocketData {
  userId: string;
  name: string;
  key: string;
  /** the room this socket has a seat in */
  code?: string;
  /** token bucket for incoming events */
  tokens: number;
  refilled: number;
}
type S = Socket<ClientEvents, ServerEvents, Record<string, never>, SocketData>;

export interface AppOptions {
  secret: string;
  origins: string[];
  onFinished: (race: FinishedRace) => Promise<void>;
  /** Set when several copies of this server share the players. Without it, this one runs every room. */
  link?: Link;
}

const MAX_ROOMS = 500;
/** How often copies report to each other, and how long until a silent one's players count as gone. */
const BEAT_MS = 1000;
const SILENT_MS = 5000;
const CLOSED = "No room with that code. Check it and try again.";
const BUSY = "The race server is busy. Try again in a moment.";

/** A room this copy runs. */
interface Own {
  room: Room;
  /** other copies with players in this room, and when each last reported */
  guests: Map<string, number>;
  savedAt: number;
  dirty: boolean;
}

type Op =
  | { op: "car"; arg: JoinArgs }
  | { op: "ready"; arg: boolean }
  | { op: "time"; arg: TimeOfDay }
  | { op: "report"; arg: CarPacket }
  | { op: "return" | "leave" | "drop"; arg?: undefined };
type Reply<T> = { ok: true; data: T } | { ok: false; error: string };
type Msg =
  | ({ k: "op"; code: string; conn: string } & Op)
  | { k: "join"; code: string; from: string; ask: string; seat: Seat }
  | { k: "start"; code: string; from: string; ask: string; conn: string }
  | { k: "reply"; ask: string; res: Reply<unknown> | "moved" }
  | { k: "alive"; code: string; from: string }
  | { k: "free"; code: string }
  | { k: "kick"; code: string; conn: string }
  | { k: "state"; code: string; data: RoomSnapshot }
  | { k: "cars"; code: string; data: SnapshotCar[] };

export function createApp(http: HttpServer, opts: AppOptions) {
  const io = new Server<ClientEvents, ServerEvents, Record<string, never>, SocketData>(http, {
    cors: { origin: opts.origins.length ? opts.origins : true },
    maxHttpBufferSize: 8_192,
    pingInterval: 8_000,
    pingTimeout: 6_000,
  });
  const { link } = opts;
  const me = link?.id ?? "only";
  const rooms = new Map<string, Own>();
  /** rooms run by another copy that players here are in */
  const away = new Map<string, string>();
  const key = new TextEncoder().encode(opts.secret);

  io.use(async (socket, next) => {
    const { token, tab } = socket.handshake.auth as { token?: unknown; tab?: unknown };
    try {
      const { payload } = await jwtVerify(String(token), key, { audience: "socket", algorithms: ["HS256"] });
      if (!payload.sub || typeof payload.name !== "string") throw new Error();
      const now = Date.now();
      socket.data = { userId: payload.sub, name: payload.name, key: `${payload.sub}:${String(tab).slice(0, 64)}`, tokens: 60, refilled: now };
      next();
    } catch {
      next(new Error("unauthorized"));
    }
  });

  // ---- Sockets on this copy

  const connOf = (s: S) => `${me}/${s.id}`;
  const homeOf = (conn: string) => conn.slice(0, conn.indexOf("/"));
  const socketOf = (conn: string) => (homeOf(conn) === me ? (io.sockets.sockets.get(conn.slice(me.length + 1)) as S | undefined) : undefined);
  const localCount = (code: string) => io.sockets.adapter.rooms.get(code)?.size ?? 0;

  // ---- Rooms this copy runs

  function run(code: string, make: (hooks: ConstructorParameters<typeof Room>[2]) => Room) {
    const own: Own = {
      room: make({
        changed: () => {
          own.dirty = true;
          const data = own.room.snapshot();
          io.to(code).emit("room:state", data);
          for (const g of own.guests.keys()) tell(g, { k: "state", code, data });
        },
        finished: (race) => void opts.onFinished(race).catch((e) => console.error(`[race ${code}] not saved`, e)),
      }),
      guests: new Map(),
      savedAt: 0,
      dirty: true,
    };
    rooms.set(code, own);
    away.delete(code);
    wake();
    return own;
  }

  async function openRoom(isPublic: boolean): Promise<string> {
    for (;;) {
      const code = Array.from({ length: ROOM_CODE_LENGTH }, () => ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)]).join("");
      if (rooms.has(code) || (link && !(await link.create(code, isPublic)))) continue;
      run(code, (hooks) => new Room(code, isPublic, hooks));
      return code;
    }
  }

  function seat(own: Own, who: Seat): Reply<JoinData> {
    const before = own.room.players.find((p) => p.key === who.key)?.conn;
    const home = homeOf(who.conn);
    if (home !== me) own.guests.set(home, Date.now());
    const res = own.room.join(who);
    if (typeof res === "string") return { ok: false, error: res };
    // Same seat already live on another socket (a reload that beat its own disconnect): the new one takes over.
    if (before && before !== who.conn) {
      if (homeOf(before) === me) kick(before, own.room.code);
      else tell(homeOf(before), { k: "kick", code: own.room.code, conn: before });
    }
    return { ok: true, data: { playerId: res.id, room: own.room.snapshot() } };
  }
  function kick(conn: string, code: string) {
    const s = socketOf(conn);
    if (!s || s.data.code !== code) return;
    s.data.code = undefined;
    s.disconnect(true);
    settle(code);
  }

  function apply(own: Own, conn: string, { op, arg }: Op) {
    const { room } = own;
    // A seat another connection has since taken over is not found here, so a late goodbye does no harm.
    const p = room.players.find((x) => x.conn === conn);
    if (!p) return;
    if (op === "report") room.report(p, arg, Date.now());
    else if (op === "car") room.setCar(p, arg);
    else if (op === "ready") room.setReady(p, arg);
    else if (op === "time") room.setTime(p, arg);
    else if (op === "return") room.returnToLobby(p);
    else if (op === "drop") room.drop(p, Date.now());
    else room.leave(p);
  }
  function start(own: Own, conn: string): Reply<null> {
    const p = own.room.players.find((x) => x.conn === conn);
    const error = p ? own.room.start(p, Date.now()) : "You are not in a room.";
    return error ? { ok: false, error } : { ok: true, data: null };
  }

  /** Forget a room that is over, or hand it on when nobody here is in it any more. */
  function settle(code: string) {
    const own = rooms.get(code);
    if (!own) return void (localCount(code) === 0 && away.delete(code));
    if (own.room.empty) {
      rooms.delete(code);
      void link?.remove(code).catch(logged);
    } else if (link && localCount(code) === 0) void handOver(code, own);
  }

  // ---- Working with the other copies

  const logged = (e: Error) => console.error("[link]", e.message);
  const tell = (to: string, msg: Msg) => link?.send(to, msg);
  const checkpoint = ({ room }: Own) => ({ state: room.save(), joinable: room.joinable, players: room.players.length });

  async function handOver(code: string, own: Own) {
    if (rooms.get(code) !== own) return;
    rooms.delete(code);
    await link!.release(code, checkpoint(own)).catch(logged);
    for (const g of own.guests.keys()) tell(g, { k: "free", code });
  }

  function resume(code: string, state: RoomState) {
    const own = run(code, (hooks) => Room.load(state, hooks));
    // Give every copy that had players here a moment to report in; silent ones time out.
    const now = Date.now();
    for (const p of own.room.players) if (p.connected && homeOf(p.conn) !== me) own.guests.set(homeOf(p.conn), now);
    return own;
  }

  const finding = new Map<string, Promise<Own | string | null>>();
  /** Who runs this room: us, another copy's name, or null when there is no such room. Takes over a room left alone. */
  function find(code: string): Promise<Own | string | null> {
    const own = rooms.get(code);
    if (own || !link) return Promise.resolve(own ?? null);
    let f = finding.get(code);
    if (!f) {
      f = (async () => {
        for (let i = 0; i < 4; i++) {
          const state = await link.claim(code);
          if (state) return resume(code, state);
          const owner = await link.owner(code);
          if (owner === undefined) return null;
          if (owner && owner !== me) return owner;
        }
        throw new Error(`room ${code} has no owner`);
      })().finally(() => finding.delete(code));
      finding.set(code, f);
    }
    return f;
  }

  const asks = new Map<string, (r: Reply<unknown> | "moved") => void>();
  function ask<T>(to: string, msg: { k: "join"; code: string; seat: Seat } | { k: "start"; code: string; conn: string }): Promise<Reply<T> | "moved"> {
    const id = randomUUID();
    return new Promise((res) => {
      const done = (r: Reply<unknown> | "moved") => {
        clearTimeout(timer);
        asks.delete(id);
        res(r as Reply<T> | "moved");
      };
      const timer = setTimeout(() => done("moved"), 1500);
      asks.set(id, done);
      tell(to, { ...msg, from: me, ask: id });
    });
  }

  /** Keep players here attached to a room run elsewhere, whoever runs it now. */
  async function follow(code: string) {
    if (localCount(code) === 0) return void away.delete(code);
    const at = await find(code);
    if (at === null) {
      away.delete(code);
      // The browser reconnects, finds no room and says so.
      io.in(code).disconnectSockets(true);
    } else if (typeof at === "string") {
      away.set(code, at);
      tell(at, { k: "alive", code, from: me });
      wake();
    }
  }

  link?.listen((raw) => {
    const m = raw as Msg;
    if (m.k === "reply") return asks.get(m.ask)?.(m.res);
    if (m.k === "state") return void io.to(m.code).emit("room:state", m.data);
    if (m.k === "cars") return void io.to(m.code).volatile.emit("race:snapshot", m.data);
    if (m.k === "kick") return kick(m.conn, m.code);
    if (m.k === "free") return void follow(m.code).catch(logged);
    const own = rooms.get(m.code);
    if (m.k === "join" || m.k === "start") {
      const res = !own ? "moved" : m.k === "join" ? seat(own, m.seat) : start(own, m.conn);
      return tell(m.from, { k: "reply", ask: m.ask, res });
    }
    if (!own) return;
    if (m.k === "op") {
      apply(own, m.conn, m);
      if (own.room.empty) settle(m.code);
    } else {
      const known = own.guests.has(m.from);
      own.guests.set(m.from, Date.now());
      if (!known) tell(m.from, { k: "state", code: m.code, data: own.room.snapshot() });
    }
  });

  // ---- Players

  const validArgs = (a: unknown): a is JoinArgs => !!a && typeof a === "object" && isCarId((a as JoinArgs).carId) && isLivery((a as JoinArgs).livery);

  function act(s: S, o: Op) {
    const { code } = s.data;
    if (!code) return;
    const own = rooms.get(code);
    const at = away.get(code);
    if (own) apply(own, connOf(s), o);
    else if (at) tell(at, { k: "op", code, conn: connOf(s), ...o });
  }

  function leave(s: S, op: "leave" | "drop" = "leave") {
    const { code } = s.data;
    if (!code) return;
    act(s, { op });
    s.data.code = undefined;
    void s.leave(code);
    settle(code);
  }

  async function enter(s: S, code: string, a: JoinArgs): Promise<Reply<JoinData>> {
    if (s.data.code && s.data.code !== code) leave(s);
    const who: Seat = { id: randomUUID(), userId: s.data.userId, key: s.data.key, name: s.data.name, conn: connOf(s), carId: a.carId, livery: a.livery };
    // Listening before taking the seat, so no change is missed in between
    void s.join(code);
    let res: Reply<JoinData> | "moved" = "moved";
    for (let i = 0; i < 3 && res === "moved"; i++) {
      const at = await find(code);
      if (at === null) res = { ok: false, error: CLOSED };
      else if (typeof at !== "string") res = seat(at, who);
      else {
        away.set(code, at);
        wake();
        res = await ask<JoinData>(at, { k: "join", code, seat: who });
      }
    }
    if (res === "moved") res = { ok: false, error: BUSY };
    if (res.ok) s.data.code = code;
    else void s.leave(code);
    // The player may have gone while another copy was answering
    if (res.ok && !s.connected) leave(s, "drop");
    else if (!res.ok) settle(code);
    return res;
  }

  /** Runs one request at a time per socket and always answers. */
  function answer<T>(ack: Ack<T>, fn: () => Promise<Reply<T>>) {
    if (typeof ack !== "function") return;
    fn().then(ack, (e: Error) => {
      logged(e);
      ack({ ok: false, error: BUSY });
    });
  }
  const refuse = (error: string): Reply<never> => ({ ok: false, error });

  io.on("connection", (s: S) => {
    // 20 position packets a second plus lobby clicks fit easily; floods do not.
    s.use((_event, next) => {
      const d = s.data;
      const now = Date.now();
      d.tokens = Math.min(90, d.tokens + ((now - d.refilled) / 1000) * 45);
      d.refilled = now;
      if (d.tokens < 1) return;
      d.tokens--;
      next();
    });

    s.on("time:sync", (ack) => typeof ack === "function" && ack(Date.now()));

    s.on("room:create", (a, ack) =>
      answer(ack, async () => {
        if (!validArgs(a)) return refuse("Pick a car first.");
        if (rooms.size >= MAX_ROOMS) return refuse("Every room is taken. Try again shortly.");
        return enter(s, await openRoom(a.isPublic === true), a);
      }),
    );
    s.on("room:join", (a, ack) =>
      answer(ack, async () => (validArgs(a) ? enter(s, String(a.code).trim().toUpperCase().slice(0, 8), a) : refuse("Pick a car first."))),
    );
    s.on("room:quick", (a, ack) =>
      answer(ack, async () => {
        if (!validArgs(a)) return refuse("Pick a car first.");
        const open = link
          ? await link.open()
          : [...rooms.values()].map((o) => o.room).filter((r) => r.isPublic && r.joinable).sort((x, y) => y.players.length - x.players.length).map((r) => r.code);
        for (const code of open) {
          const res = await enter(s, code, a);
          if (res.ok) return res;
        }
        if (rooms.size >= MAX_ROOMS) return refuse("Every room is taken. Try again shortly.");
        return enter(s, await openRoom(true), a);
      }),
    );
    s.on("room:leave", () => leave(s));

    s.on("lobby:car", (a) => validArgs(a) && act(s, { op: "car", arg: { carId: a.carId, livery: a.livery } }));
    s.on("lobby:ready", (r) => act(s, { op: "ready", arg: r === true }));
    s.on("lobby:time", (t) => isTimeOfDay(t) && act(s, { op: "time", arg: t }));
    s.on("lobby:return", () => act(s, { op: "return" }));
    s.on("lobby:start", (ack) =>
      answer(ack, async () => {
        const { code } = s.data;
        const at = code ? await find(code) : null;
        if (!code || !at) return refuse("You are not in a room.");
        if (typeof at !== "string") return start(at, connOf(s));
        const res = await ask<null>(at, { k: "start", code, conn: connOf(s) });
        return res === "moved" ? refuse(BUSY) : res;
      }),
    );

    s.on("race:state", (p) => {
      if (!Array.isArray(p) || p.length !== 8 || !p.every((n) => typeof n === "number" && Number.isFinite(n))) return;
      act(s, { op: "report", arg: [...p] as CarPacket });
    });

    s.on("disconnect", () => leave(s, "drop"));
  });

  // ---- The clock. Stopped while there is nothing to run, so an idle copy costs nothing.

  let timer: ReturnType<typeof setInterval> | undefined;
  let beatAt = 0;
  function wake() {
    timer ??= setInterval(tick, 1000 / SNAPSHOT_HZ);
  }
  function tick() {
    const now = Date.now();
    const beat = now - beatAt >= BEAT_MS;
    if (beat) beatAt = now;
    for (const [code, own] of rooms) {
      const { room, guests } = own;
      if (beat) {
        for (const [g, heard] of guests) if (now - heard > SILENT_MS) guests.delete(g);
        for (const p of room.players) if (p.connected && !(homeOf(p.conn) === me ? socketOf(p.conn) : guests.has(homeOf(p.conn)))) room.drop(p, now);
      }
      room.tick(now);
      if (room.empty) {
        settle(code);
        continue;
      }
      if (room.phase === "racing" || room.phase === "countdown") {
        const data = room.cars();
        io.to(code).volatile.emit("race:snapshot", data);
        for (const g of guests.keys()) tell(g, { k: "cars", code, data });
      }
      if (link && (now - own.savedAt >= BEAT_MS || (own.dirty && now - own.savedAt >= 150))) {
        own.savedAt = now;
        own.dirty = false;
        link.save(code, checkpoint(own)).then((ours) => {
          // Too slow, and another copy took the room: play on through it.
          if (!ours && rooms.get(code) === own) {
            rooms.delete(code);
            void follow(code).catch(logged);
          }
        }, logged);
      }
    }
    if (beat) for (const code of away.keys()) void follow(code).catch(logged);
    if (rooms.size === 0 && away.size === 0) {
      clearInterval(timer);
      timer = undefined;
    }
  }

  return {
    io,
    rooms,
    close: async () => {
      clearInterval(timer);
      timer = undefined;
      if (link) {
        const now = Date.now();
        await Promise.all([...rooms].map(([code, own]) => {
          for (const p of [...own.room.players]) if (p.connected && homeOf(p.conn) === me) own.room.drop(p, now);
          return handOver(code, own);
        }));
      }
      await io.close();
      await link?.close();
    },
  };
}
