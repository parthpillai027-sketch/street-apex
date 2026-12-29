import { randomInt, randomUUID } from "node:crypto";
import type { Server as HttpServer } from "node:http";
import { jwtVerify } from "jose";
import { Server, type Socket } from "socket.io";
import {
  ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH, SNAPSHOT_HZ, isCarId, isLivery, isTimeOfDay,
  type Ack, type CarPacket, type ClientEvents, type JoinArgs, type JoinData, type ServerEvents,
} from "@apex/shared";
import { Room, type FinishedRace, type Player } from "./room";

interface SocketData {
  userId: string;
  name: string;
  key: string;
  room?: Room;
  player?: Player;
  /** token bucket for incoming events */
  tokens: number;
  refilled: number;
}
type S = Socket<ClientEvents, ServerEvents, Record<string, never>, SocketData>;

export interface AppOptions {
  secret: string;
  origins: string[];
  onFinished: (race: FinishedRace) => Promise<void>;
}

const MAX_ROOMS = 500;

export function createApp(http: HttpServer, opts: AppOptions) {
  const io = new Server<ClientEvents, ServerEvents, Record<string, never>, SocketData>(http, {
    cors: { origin: opts.origins.length ? opts.origins : true },
    maxHttpBufferSize: 8_192,
    pingInterval: 8_000,
    pingTimeout: 6_000,
  });
  const rooms = new Map<string, Room>();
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

  const newCode = () => {
    for (;;) {
      const code = Array.from({ length: ROOM_CODE_LENGTH }, () => ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)]).join("");
      if (!rooms.has(code)) return code;
    }
  };
  const openRoom = (isPublic: boolean) => {
    const code = newCode();
    const room: Room = new Room(code, isPublic, {
      changed: () => io.to(code).emit("room:state", room.snapshot()),
      finished: (race) => void opts.onFinished(race).catch((e) => console.error(`[race ${code}] not saved`, e)),
    });
    rooms.set(code, room);
    return room;
  };

  const validArgs = (a: unknown): a is JoinArgs => !!a && typeof a === "object" && isCarId((a as JoinArgs).carId) && isLivery((a as JoinArgs).livery);

  function leave(s: S) {
    const { room, player } = s.data;
    if (!room || !player) return;
    s.data.room = s.data.player = undefined;
    void s.leave(room.code);
    room.leave(player);
    if (room.empty) rooms.delete(room.code);
  }

  function enter(s: S, room: Room, a: JoinArgs, ack: Ack<JoinData>) {
    if (s.data.room && s.data.room !== room) leave(s);
    // Same seat already live on another socket (a reload that beat its own disconnect): the new one takes over.
    for (const other of io.sockets.sockets.values() as Iterable<S>) {
      if (other !== s && other.data.key === s.data.key && other.data.room === room) {
        other.data.room = other.data.player = undefined;
        other.disconnect(true);
      }
    }
    void s.join(room.code);
    const res = room.join({ id: randomUUID(), userId: s.data.userId, key: s.data.key, name: s.data.name, carId: a.carId, livery: a.livery });
    if (typeof res === "string") {
      void s.leave(room.code);
      return ack({ ok: false, error: res });
    }
    s.data.room = room;
    s.data.player = res;
    ack({ ok: true, data: { playerId: res.id, room: room.snapshot() } });
  }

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

    s.on("room:create", (a, ack) => {
      if (typeof ack !== "function") return;
      if (!validArgs(a)) return ack({ ok: false, error: "Pick a car first." });
      if (rooms.size >= MAX_ROOMS) return ack({ ok: false, error: "Every room is taken. Try again shortly." });
      enter(s, openRoom(a.isPublic === true), a, ack);
    });
    s.on("room:join", (a, ack) => {
      if (typeof ack !== "function") return;
      if (!validArgs(a)) return ack({ ok: false, error: "Pick a car first." });
      const room = rooms.get(String(a.code).trim().toUpperCase());
      if (!room) return ack({ ok: false, error: "No room with that code. Check it and try again." });
      enter(s, room, a, ack);
    });
    s.on("room:quick", (a, ack) => {
      if (typeof ack !== "function") return;
      if (!validArgs(a)) return ack({ ok: false, error: "Pick a car first." });
      const open = [...rooms.values()].filter((r) => r.isPublic && r.joinable).sort((x, y) => y.players.length - x.players.length)[0];
      if (!open && rooms.size >= MAX_ROOMS) return ack({ ok: false, error: "Every room is taken. Try again shortly." });
      enter(s, open ?? openRoom(true), a, ack);
    });
    s.on("room:leave", () => leave(s));

    s.on("lobby:car", (a) => s.data.player && validArgs(a) && s.data.room?.setCar(s.data.player, a));
    s.on("lobby:ready", (r) => s.data.player && s.data.room?.setReady(s.data.player, r === true));
    s.on("lobby:time", (t) => s.data.player && isTimeOfDay(t) && s.data.room?.setTime(s.data.player, t));
    s.on("lobby:return", () => s.data.player && s.data.room?.returnToLobby(s.data.player));
    s.on("lobby:start", (ack) => {
      if (typeof ack !== "function") return;
      const { room, player } = s.data;
      const error = room && player ? room.start(player, Date.now()) : "You are not in a room.";
      ack(error ? { ok: false, error } : { ok: true, data: null });
    });

    s.on("race:state", (p) => {
      const { room, player } = s.data;
      if (!room || !player || !Array.isArray(p) || p.length !== 8 || !p.every((n) => typeof n === "number" && Number.isFinite(n))) return;
      room.report(player, [...p] as CarPacket, Date.now());
    });

    s.on("disconnect", () => {
      const { room, player } = s.data;
      if (room && player) room.drop(player, Date.now());
    });
  });

  const timer = setInterval(() => {
    const now = Date.now();
    for (const [code, room] of rooms) {
      room.tick(now);
      if (room.empty) rooms.delete(code);
      else if (room.phase === "racing" || room.phase === "countdown") io.to(code).volatile.emit("race:snapshot", room.cars());
    }
  }, 1000 / SNAPSHOT_HZ);

  return {
    io,
    rooms,
    close: async () => {
      clearInterval(timer);
      await io.close();
    },
  };
}
