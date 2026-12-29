import {
  COUNTDOWN_MS, LapTracker, MAX_PLAYERS, MIN_PLAYERS, RACE_LAPS, SPEED_CEILING, deltaS, gridSlot, projectToTrack, wrapS,
  type CarId, type CarPacket, type JoinArgs, type LapTime, type RaceResultEntry, type RoomPhase, type RoomSnapshot, type SnapshotCar, type TimeOfDay,
} from "@apex/shared";

export const FINISH_WINDOW_MS = 60_000;
export const RACE_LIMIT_MS = 10 * 60_000;
export const RESULTS_MS = 60_000;
export const REJOIN_GRACE_MS = 15_000;

interface Runner {
  tracker: LapTracker;
  packet: CarPacket | null;
  /** last accepted position along the lap */
  s: number;
  lastAt: number;
  finishMs: number | null;
  retired: boolean;
}

export interface Player {
  /** public id, random per join */
  id: string;
  userId: string;
  /** private seat key: user + browser tab */
  key: string;
  name: string;
  carId: CarId;
  livery: number;
  ready: boolean;
  slot: number;
  connected: boolean;
  leftAt: number;
  /** the connection that holds this seat */
  conn: string;
  run: Runner | null;
}

/** Who is asking for a seat. */
export type Seat = Pick<Player, "id" | "userId" | "key" | "name" | "conn"> & JoinArgs;

export interface FinishedRace {
  code: string;
  startedAt: number;
  finishedAt: number;
  entries: (RaceResultEntry & { userId: string; laps: LapTime[] })[];
}

/** Everything about a room, as plain data. */
export interface RoomState {
  code: string;
  isPublic: boolean;
  phase: RoomPhase;
  players: Player[];
  timeOfDay: TimeOfDay;
  startAt: number | null;
  hostId: string;
  results: RaceResultEntry[] | null;
  firstFinish: number;
  endedAt: number;
}

export interface RoomHooks {
  changed: () => void;
  finished: (race: FinishedRace) => void;
}

/**
 * One race room. Holds no timers and never reads the clock itself: the server ticks it,
 * which is also how the tests run a full race in milliseconds.
 *
 * Clients simulate their own car; this class decides laps, positions and the finish
 * from the reported positions, and ignores movement no car could make.
 */
export class Room {
  phase: RoomPhase = "lobby";
  players: Player[] = [];
  timeOfDay: TimeOfDay = "dusk";
  startAt: number | null = null;
  private hostId = "";
  private results: RaceResultEntry[] | null = null;
  private firstFinish = 0;
  private endedAt = 0;

  constructor(readonly code: string, readonly isPublic: boolean, private hooks: RoomHooks) {}

  /** Plain data to carry on from elsewhere. Pass it through JSON before using it: it shares objects with this room. */
  save(): RoomState {
    const { code, isPublic, phase, players, timeOfDay, startAt, hostId, results, firstFinish, endedAt } = this;
    return { code, isPublic, phase, players, timeOfDay, startAt, hostId, results, firstFinish, endedAt };
  }
  static load(state: RoomState, hooks: RoomHooks): Room {
    const room = new Room(state.code, state.isPublic, hooks);
    room.phase = state.phase;
    room.timeOfDay = state.timeOfDay;
    room.startAt = state.startAt;
    room.hostId = state.hostId;
    room.results = state.results;
    room.firstFinish = state.firstFinish;
    room.endedAt = state.endedAt;
    room.players = state.players.map((p) => ({ ...p, run: p.run && { ...p.run, tracker: Object.assign(new LapTracker(0, null), p.run.tracker) } }));
    return room;
  }

  get joinable() {
    return this.phase === "lobby" && this.players.length < MAX_PLAYERS;
  }
  get empty() {
    return this.players.length === 0;
  }

  snapshot(): RoomSnapshot {
    return {
      code: this.code,
      phase: this.phase,
      isPublic: this.isPublic,
      laps: RACE_LAPS,
      timeOfDay: this.timeOfDay,
      startAt: this.startAt,
      results: this.results,
      players: this.players.map((p) => ({
        id: p.id, name: p.name, carId: p.carId, livery: p.livery, ready: p.ready, connected: p.connected, isHost: p.id === this.hostId, slot: p.slot,
      })),
    };
  }

  /** Adds a player, or gives a returning one their seat back. Returns an error string when full or busy. */
  join(who: Seat): Player | string {
    const back = this.players.find((p) => p.key === who.key);
    if (back) {
      back.connected = true;
      back.conn = who.conn;
      if (this.phase === "lobby") Object.assign(back, { carId: who.carId, livery: who.livery });
      this.hooks.changed();
      return back;
    }
    if (this.phase !== "lobby") return "That race has already started. Try again in a few minutes.";
    if (this.players.length >= MAX_PLAYERS) return "That room is full.";
    const slot = [0, 1, 2, 3].find((s) => !this.players.some((p) => p.slot === s))!;
    const p: Player = { ...who, ready: false, slot, connected: true, leftAt: 0, run: null };
    this.players.push(p);
    if (!this.hostId) this.hostId = p.id;
    this.hooks.changed();
    return p;
  }

  leave(p: Player) {
    if ((this.phase === "countdown" || this.phase === "racing") && p.run && p.run.finishMs === null) {
      // Keep the entry so the results show a DNF.
      p.run.retired = true;
      p.connected = false;
      p.key = "";
      this.passHost();
      this.hooks.changed();
      return;
    }
    this.players = this.players.filter((x) => x !== p);
    this.passHost();
    this.hooks.changed();
  }

  drop(p: Player, now: number) {
    p.connected = false;
    p.leftAt = now;
    p.ready = false;
    this.passHost();
    this.hooks.changed();
  }

  private passHost() {
    if (this.players.some((p) => p.id === this.hostId && p.connected)) return;
    this.hostId = (this.players.find((p) => p.connected) ?? this.players[0])?.id ?? "";
    const host = this.players.find((p) => p.id === this.hostId);
    if (host) host.ready = false;
  }

  setCar(p: Player, a: JoinArgs) {
    if (this.phase !== "lobby") return;
    p.carId = a.carId;
    p.livery = a.livery;
    this.hooks.changed();
  }
  setReady(p: Player, ready: boolean) {
    if (this.phase !== "lobby") return;
    p.ready = ready;
    this.hooks.changed();
  }
  setTime(p: Player, t: TimeOfDay) {
    if (this.phase !== "lobby" || p.id !== this.hostId) return;
    this.timeOfDay = t;
    this.hooks.changed();
  }

  start(p: Player, now: number): string | null {
    if (p.id !== this.hostId) return "Only the host can start the race.";
    if (this.phase !== "lobby") return "The race is already on.";
    if (this.players.length < MIN_PLAYERS) return `You need at least ${MIN_PLAYERS} drivers.`;
    if (this.players.some((x) => x.id !== this.hostId && !x.ready)) return "Not everyone is ready.";
    if (this.players.some((x) => !x.connected)) return "Someone has lost their connection.";
    this.phase = "countdown";
    // An extra second lets every browser switch scene before the lights.
    this.startAt = now + COUNTDOWN_MS + 1000;
    this.firstFinish = 0;
    this.results = null;
    // Close any gap left by someone who quit the lobby.
    this.players.forEach((x, slot) => {
      x.slot = slot;
      const g = gridSlot(slot);
      x.run = { tracker: new LapTracker(wrapS(g.s), 0), packet: null, s: wrapS(g.s), lastAt: this.startAt!, finishMs: null, retired: false };
    });
    this.hooks.changed();
    return null;
  }

  /** A position report. Returns false when it was rejected. */
  report(p: Player, packet: CarPacket, now: number): boolean {
    const r = p.run;
    if (!r || r.retired || (this.phase !== "racing" && this.phase !== "countdown") || this.startAt === null) return false;
    // Trust the sender's timestamp only within what latency can explain.
    const t = Math.min(now + 40, Math.max(now - 400, packet[0]));
    if (r.packet && t <= r.packet[0]) return false;
    const pr = projectToTrack(packet[1], packet[2]);
    if (Math.abs(pr.lateral) > 20) return false;
    const moved = Math.abs(deltaS(r.s, pr.s));
    const allowed = SPEED_CEILING * (Math.max(0, t - r.lastAt) / 1000) + 12;
    if (moved > allowed) return false;
    if (t < this.startAt && moved > 6) return false;

    packet[0] = t;
    r.packet = packet;
    r.s = pr.s;
    r.lastAt = Math.max(t, this.startAt);
    if (t >= this.startAt && r.finishMs === null) {
      r.tracker.update(pr.s, t - this.startAt);
      if (r.tracker.laps.length >= RACE_LAPS) {
        r.finishMs = r.tracker.laps.slice(0, RACE_LAPS).reduce((a, l) => a + l.lapMs, 0);
        this.firstFinish ||= now;
      }
    }
    return true;
  }

  tick(now: number) {
    for (const p of [...this.players]) {
      if (p.connected || now - p.leftAt < REJOIN_GRACE_MS) continue;
      if (this.phase === "lobby" || this.phase === "results") this.leave(p);
      else if (p.run && !p.run.retired) this.leave(p);
    }
    if (this.phase === "countdown" && now >= this.startAt!) {
      this.phase = "racing";
      this.hooks.changed();
    }
    if (this.phase === "racing") {
      const running = this.players.filter((p) => p.run && p.run.finishMs === null && !p.run.retired);
      // Give the last finisher a moment to cross on everyone's screen.
      const allIn = running.length === 0 && now - (this.firstFinish || now - 9999) > 1800;
      if (allIn || (this.firstFinish && now - this.firstFinish > FINISH_WINDOW_MS) || now - this.startAt! > RACE_LIMIT_MS) this.finish(now);
    }
    if (this.phase === "results" && now - this.endedAt > RESULTS_MS) this.toLobby();
  }

  /** Finishers by time, then everyone else by distance covered. */
  private order(): Player[] {
    const score = (p: Player) => (p.run?.finishMs != null ? 1e9 - p.run.finishMs : (p.run?.tracker.dist ?? -1e6) - (p.run?.retired ? 1e6 : 0));
    return this.players.filter((p) => p.run).sort((a, b) => score(b) - score(a));
  }

  cars(): SnapshotCar[] {
    return this.order().map((p, i) => ({
      slot: p.slot, p: p.run!.packet, lap: Math.min(RACE_LAPS, p.run!.tracker.lap), position: i + 1, dist: Math.round(p.run!.tracker.dist), finished: p.run!.finishMs !== null,
    }));
  }

  private finish(now: number) {
    const entries = this.order().map((p, i) => ({
      playerId: p.id, userId: p.userId, name: p.name, carId: p.carId, livery: p.livery, position: i + 1,
      totalMs: p.run!.finishMs, bestLapMs: p.run!.tracker.best?.lapMs ?? null, dnf: p.run!.finishMs === null, laps: p.run!.tracker.laps.slice(0, RACE_LAPS),
    }));
    this.results = entries.map(({ userId: _u, laps: _l, ...pub }) => pub);
    this.phase = "results";
    this.endedAt = now;
    const startedAt = this.startAt!;
    for (const p of [...this.players]) {
      if (p.run?.retired) this.players = this.players.filter((x) => x !== p);
      p.run = null;
      p.ready = false;
    }
    this.passHost();
    this.hooks.changed();
    this.hooks.finished({ code: this.code, startedAt, finishedAt: now, entries });
  }

  returnToLobby(p: Player) {
    if (this.phase === "results" && p.id === this.hostId) this.toLobby();
  }
  private toLobby() {
    this.phase = "lobby";
    this.startAt = null;
    this.results = null;
    this.hooks.changed();
  }
}
