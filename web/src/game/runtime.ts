import { CARS, LapTracker, RemoteBuffer, createCar, gridSlot, trackPoint, type CarSpec, type CarState, type LapEvent, type RemoteView, type Ride, type Rival, type SnapshotCar } from "@apex/shared";

/** Per-frame game state. Lives outside React: the canvas writes it, the HUD reads it. */
export interface Remote {
  slot: number;
  buffer: RemoteBuffer;
  view: RemoteView | null;
  info: SnapshotCar | null;
}
/** Your best lap on this device, for the sector splits */
export interface BestLap {
  lapMs: number;
  sectors: number[];
}

/** Where the menu car is parked and the podium stands. */
export const SHOWCASE = trackPoint(560, 1.5);

const g = gridSlot(0);
export const rt = {
  spec: CARS.malabar as CarSpec,
  car: createCar(g.x, g.z, g.heading) as CarState,
  prev: { x: g.x, z: g.z, heading: g.heading },
  /** interpolated pose that gets drawn */
  view: { x: g.x, z: g.z, heading: g.heading },
  tracker: new LapTracker(g.s, null),
  /** ms on the race clock; negative during the countdown */
  clock: -3000,
  live: false,
  finished: false,
  /** solo race time at the flag, ms */
  finishMs: 0,
  wrongWay: 0,
  /** seconds the car has been asked to move and has not */
  stuck: 0,
  position: 1,
  slot: 0,
  remotes: new Map<number, Remote>(),
  /** computer drivers, solo only; what they look like this frame goes into remotes like anyone else's */
  rivals: [] as Rival[],
  best: null as BestLap | null,
  /** camera shake energy, decays */
  shake: 0,
  hit: 0,
  /** the player's suspension */
  ride: null as Ride | null,
  hitSide: 0,
  /** the player's body lean on top of the suspension, for the view from the seat */
  lean: { roll: 0, pitch: 0 },
  /** last pass within a hair of somebody */
  nearMiss: { at: -1e9, text: "" },
  events: [] as LapEvent[],
  fps: 60,
};

export function placeOnGrid(spec: CarSpec, slot: number, raceClock: boolean) {
  const p = gridSlot(slot);
  rt.spec = spec;
  rt.car = createCar(p.x, p.z, p.heading);
  rt.prev = { x: p.x, z: p.z, heading: p.heading };
  rt.view = { ...rt.prev };
  rt.tracker = new LapTracker(rt.car.s, raceClock ? 0 : null);
  rt.finished = false;
  rt.finishMs = 0;
  rt.wrongWay = rt.stuck = 0;
  rt.nearMiss.at = -1e9;
  rt.shake = rt.hit = 0;
  rt.events = [];
  rt.position = slot + 1;
  rt.slot = slot;
}

/** Named for the ghost car it once also stored, so earlier best laps still count */
const BEST_KEY = "apex-ghost-v1";
export function loadBest(): BestLap | null {
  try {
    const v = JSON.parse(localStorage.getItem(BEST_KEY) ?? "null") as BestLap | null;
    return v && v.lapMs > 0 && Array.isArray(v.sectors) ? { lapMs: v.lapMs, sectors: v.sectors } : null;
  } catch {
    return null;
  }
}
export function saveBest(b: BestLap) {
  try {
    localStorage.setItem(BEST_KEY, JSON.stringify(b));
  } catch {
    // Storage full or blocked: it still counts for this session.
  }
}
