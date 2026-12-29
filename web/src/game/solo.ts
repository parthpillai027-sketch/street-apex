import { CARS, type LapEvent } from "@apex/shared";
import { api } from "@/lib/api";
import type { LapSaved, Profile } from "@/lib/api-types";
import { audio } from "./audio";
import { GHOST_STEP, ghostAt, loadGhost, placeOnGrid, rt, saveGhost } from "./runtime";
import { useGame } from "./store";

let recording: number[] = [];

export function startSolo() {
  const { carId } = useGame.getState();
  placeOnGrid(CARS[carId], 0, false);
  rt.clock = -3000;
  rt.live = true;
  rt.ghost = loadGhost();
  rt.ghostView = null;
  rt.remotes.clear();
  recording = [];
  useGame.getState().set({ soloLaps: [], paused: false });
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
