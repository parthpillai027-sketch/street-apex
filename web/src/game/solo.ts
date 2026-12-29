import { CARS, FLAG_BRAKE, FLAG_DRIFT, FLAG_NITRO, PLAYER_SLOT, RemoteBuffer, createRivals, wrapAngle, type LapEvent } from "@apex/shared";
import { api } from "@/lib/api";
import type { LapSaved, Profile } from "@/lib/api-types";
import { audio } from "./audio";
import { GHOST_STEP, ghostAt, loadGhost, placeOnGrid, rt, saveGhost } from "./runtime";
import { useGame } from "./store";

let recording: number[] = [];

/** House drivers from the leaderboard, in grid order */
const NAMES = ["Tai_Turbo", "Signal_Tod", "Cutting_Chai"];

export function startSolo() {
  const { carId, livery } = useGame.getState();
  placeOnGrid(CARS[carId], PLAYER_SLOT, false);
  rt.clock = -3000;
  rt.live = true;
  rt.ghost = loadGhost();
  rt.ghostView = null;
  rt.remotes.clear();
  rt.rivals = createRivals();
  for (const r of rt.rivals) rt.remotes.set(r.slot, { slot: r.slot, buffer: new RemoteBuffer(), view: null, info: null });
  showRivals(1);
  recording = [];
  useGame.getState().set({
    soloLaps: [], paused: false,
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
  rt.position = 1 + rt.rivals.filter((r) => r.tracker.dist > rt.tracker.dist).length;
}

/** After every physics step. */
export function soloStep(events: LapEvent[]) {
  for (const e of events) {
    if (e.type === "sector") rt.events.push(e);
    else {
      rt.events.push(e);
      finishLap(e);
      recording = [];
    }
  }
  if (rt.tracker.timing) {
    const ms = rt.tracker.currentLapMs(rt.clock);
    if (ms >= (recording.length / 3) * GHOST_STEP) recording.push(+rt.car.x.toFixed(2), +rt.car.z.toFixed(2), +rt.car.heading.toFixed(3));
  }
}

export function soloFrame() {
  rt.ghostView = rt.ghost && rt.tracker.timing ? ghostAt(rt.ghost, rt.tracker.currentLapMs(rt.clock)) : null;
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
