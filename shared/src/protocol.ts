import type { CarId } from "./cars";

export const TIMES_OF_DAY = ["golden", "dusk", "midnight", "overcast"] as const;
export type TimeOfDay = (typeof TIMES_OF_DAY)[number];
export const isTimeOfDay = (v: unknown): v is TimeOfDay => (TIMES_OF_DAY as readonly unknown[]).includes(v);

export const MAX_PLAYERS = 4;
export const MIN_PLAYERS = 2;
export const SNAPSHOT_HZ = 20;
/** Remote cars are drawn this far in the past so there is a packet on each side. */
export const INTERP_DELAY_MS = 110;
/** Lights sequence: 3-2-1 then go. */
export const COUNTDOWN_MS = 3000;
export const ROOM_CODE_LENGTH = 4;
/** No I, O, 0 or 1: codes get read out loud. */
export const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export type RoomPhase = "lobby" | "countdown" | "racing" | "results";

export interface RoomPlayer {
  id: string;
  name: string;
  carId: CarId;
  livery: number;
  ready: boolean;
  connected: boolean;
  isHost: boolean;
  slot: number;
}

export interface RoomSnapshot {
  code: string;
  phase: RoomPhase;
  isPublic: boolean;
  laps: number;
  timeOfDay: TimeOfDay;
  players: RoomPlayer[];
  /** server ms; set from countdown onwards */
  startAt: number | null;
  results: RaceResultEntry[] | null;
}

export interface RaceResultEntry {
  playerId: string;
  name: string;
  carId: CarId;
  livery: number;
  position: number;
  totalMs: number | null;
  bestLapMs: number | null;
  dnf: boolean;
}

export const FLAG_NITRO = 1;
export const FLAG_DRIFT = 2;
export const FLAG_BRAKE = 4;

/** [t, x, z, heading, vx, vz, steer, flags] - t is the sender's estimate of server time */
export type CarPacket = [number, number, number, number, number, number, number, number];

export interface SnapshotCar {
  slot: number;
  /** null until the first packet arrives */
  p: CarPacket | null;
  lap: number;
  position: number;
  dist: number;
  finished: boolean;
}

export type Ack<T> = (res: { ok: true; data: T } | { ok: false; error: string }) => void;
export interface JoinData {
  playerId: string;
  room: RoomSnapshot;
}
export interface JoinArgs {
  carId: CarId;
  livery: number;
}

export interface ClientEvents {
  "time:sync": (ack: (serverNow: number) => void) => void;
  "room:create": (args: JoinArgs & { isPublic: boolean }, ack: Ack<JoinData>) => void;
  "room:join": (args: JoinArgs & { code: string }, ack: Ack<JoinData>) => void;
  "room:quick": (args: JoinArgs, ack: Ack<JoinData>) => void;
  "room:leave": () => void;
  "lobby:car": (args: JoinArgs) => void;
  "lobby:ready": (ready: boolean) => void;
  "lobby:time": (tod: TimeOfDay) => void;
  "lobby:start": (ack: Ack<null>) => void;
  "lobby:return": () => void;
  "race:state": (packet: CarPacket) => void;
}

export interface ServerEvents {
  "room:state": (room: RoomSnapshot) => void;
  "race:snapshot": (cars: SnapshotCar[]) => void;
}

/** What the web app signs and the socket server verifies. */
export interface SocketClaims {
  sub: string;
  name: string;
}
