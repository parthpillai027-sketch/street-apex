import { CARS, FLAG_BRAKE, FLAG_DRIFT, FLAG_NITRO, PLAYER_SLOT, RACE_LAPS, RemoteBuffer, createRivals, finishTime, gradeFor, wrapAngle, type Difficulty, type LapEvent } from "@apex/shared";
import { api } from "@/lib/api";
import type { LapSaved, Profile } from "@/lib/api-types";
import { audio } from "./audio";
import { GHOST_STEP, ghostAt, loadGhost, placeOnGrid, rt, saveGhost } from "./runtime";
import { useGame, type SoloRow } from "./store";

let recording: number[] = [];

/** House drivers from the leaderboard, in grid order */
const NAMES = ["Tai_Turbo", "Signal_Tod", "Cutting_Chai"];

export function startSolo() {
  const { carId, livery, difficulty } = useGame.getState();
  placeOnGrid(CARS[carId], PLAYER_SLOT, false);
  rt.clock = -3000;
  rt.live = true;
  rt.ghost = loadGhost();
  rt.ghostView = null;
  rt.remotes.clear();
  rt.rivals = createRivals(difficulty, 1 + Math.floor(Math.random() * 1e6));
  for (const r of rt.rivals) rt.remotes.set(r.slot, { slot: r.slot, buffer: new RemoteBuffer(), view: null, info: null });
  showRivals(1);
  recording = [];
  useGame.getState().set({
    soloLaps: [], soloResult: null, paused: false,
    rivals: rt.rivals.map((r) => ({
      id: NAMES[r.slot]!, name: NAMES[r.slot]!, carId: r.carId, slot: r.slot, ready: true, connected: true, isHost: false,
      // Never the same colours as the player
      livery: r.carId === carId && livery === 0 ? 1 : 0,
    })),
  });
}

/** Where each computer driver is drawn: u of the way from the last physics step to this one. */
export function showRivals(u: number) {
  for (const r of rt.rivals) {
    const c = r.car;
    const remote = rt.remotes.get(r.slot);
    if (!remote) continue;
    remote.view = {
      x: r.prev.x + (c.x - r.prev.x) * u, z: r.prev.z + (c.z - r.prev.z) * u, heading: r.prev.heading + wrapAngle(c.heading - r.prev.heading) * u,
      vx: c.vx, vz: c.vz, steer: c.steer,
      flags: (c.nitroOn ? FLAG_NITRO : 0) | (c.braking ? FLAG_BRAKE : 0) | (c.drifting ? FLAG_DRIFT : 0),
    };
  }
  if (!rt.finished) rt.position = 1 + rt.rivals.filter((r) => r.tracker.dist > rt.tracker.dist).length;
}

/** After every physics step. */
export function soloStep(events: LapEvent[]) {
  for (const e of events) {
    if (e.type === "sector") rt.events.push(e);
    else {
      rt.events.push(e);
      finishLap(e);
      recording = [];
      if (e.lap === RACE_LAPS) return finishRace();
    }
  }
  if (rt.tracker.timing) {
    const ms = rt.tracker.currentLapMs(rt.clock);
    if (ms >= (recording.length / 3) * GHOST_STEP) recording.push(+rt.car.x.toFixed(2), +rt.car.z.toFixed(2), +rt.car.heading.toFixed(3));
  }
}

export function soloFrame() {
  rt.ghostView = rt.ghost && rt.tracker.timing && !rt.finished ? ghostAt(rt.ghost, rt.tracker.currentLapMs(rt.clock)) : null;
}

const RECORDS = "apex-solo-records-v1";
function records(): Partial<Record<Difficulty, number>> {
  try {
    return (JSON.parse(localStorage.getItem(RECORDS) ?? "{}") as Partial<Record<Difficulty, number>>) ?? {};
  } catch {
    return {};
  }
}

function finishRace() {
  const { carId, livery, difficulty, rivals, profile, set } = useGame.getState();
  rt.finishMs = Math.round(rt.tracker.crossedAt);
  rt.finished = true;
  const rows: SoloRow[] = [
    { id: "you", name: profile?.username ?? "You", carId, livery, ms: rt.finishMs, estimated: false, you: true },
    ...rt.rivals.flatMap((r) => {
      const p = rivals.find((x) => x.slot === r.slot);
      const t = finishTime(r, rt.clock);
      // Anyone still driving is behind, whatever their average says
      return p ? [{ id: p.id, name: p.name, carId: p.carId, livery: p.livery, estimated: t.estimated, ms: t.estimated ? Math.max(t.ms, rt.finishMs + 10) : t.ms, you: false }] : [];
    }),
  ].sort((a, b) => a.ms - b.ms);
  rt.position = rows.findIndex((r) => r.you) + 1;
  const old = records();
  const previousMs = old[difficulty] ?? null;
  if (previousMs === null || rt.finishMs < previousMs) {
    try {
      localStorage.setItem(RECORDS, JSON.stringify({ ...old, [difficulty]: rt.finishMs }));
    } catch {
      // Storage blocked: the result still shows.
    }
  }
  if (rt.position === 1) audio.fanfare();
  set({ soloResult: { place: rt.position, totalMs: rt.finishMs, bestLapMs: rt.tracker.best!.lapMs, grade: gradeFor(rt.finishMs), difficulty, rows, previousMs } });
}

function finishLap(e: Extract<LapEvent, { type: "lap" }>) {
  const { carId, livery, soloLaps, set, toast } = useGame.getState();
  set({ soloLaps: [...soloLaps, e.time] });
  const better = !rt.ghost || e.time.lapMs < rt.ghost.lapMs;
  audio.chime(better);
  if (better) {
    rt.ghost = { lapMs: e.time.lapMs, sectors: e.time.sectors, carId, livery, frames: recording };
    saveGhost(rt.ghost);
  }
  void api<LapSaved>("/api/laps", { method: "POST", body: { carId, lapMs: e.time.lapMs, sectors: e.time.sectors } }).then(
    (r) => {
      if (r.personalBest) toast(`Personal best. You are P${r.rank} on the leaderboard.`, "good");
      const p = useGame.getState().profile;
      if (p && r.personalBest) set({ profile: { ...p, bestLapMs: e.time.lapMs } as Profile });
    },
    (err: Error) => toast(`Lap not saved: ${err.message}`, "bad"),
  );
}
