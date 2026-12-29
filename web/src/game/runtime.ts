import { CARS, LapTracker, RemoteBuffer, createCar, gridSlot, trackPoint, type CarId, type CarSpec, type CarState, type LapEvent, type RemoteView, type Ride, type Rival, type SnapshotCar } from "@apex/shared";

/** Per-frame game state. Lives outside React: the canvas writes it, the HUD reads it. */
export interface Remote {
  slot: number;
  buffer: RemoteBuffer;
  view: RemoteView | null;
  info: SnapshotCar | null;
}
export interface GhostLap {
  lapMs: number;
  sectors: number[];
  carId: CarId;
  livery: number;
  /** flat [x, z, heading, ...] every GHOST_STEP ms from the start line */
  frames: number[];
}
export const GHOST_STEP = 50;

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
  ghost: null as GhostLap | null,
  ghostView: null as { x: number; z: number; heading: number } | null,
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

const GHOST_KEY = "apex-ghost-v1";
export function loadGhost(): GhostLap | null {
  try {
    const v = JSON.parse(localStorage.getItem(GHOST_KEY) ?? "null") as GhostLap | null;
    return v && Array.isArray(v.frames) && v.frames.length > 30 && v.carId in CARS ? v : null;
  } catch {
    return null;
  }
}
export function saveGhost(gh: GhostLap) {
  try {
    localStorage.setItem(GHOST_KEY, JSON.stringify(gh));
  } catch {
    // Storage full or blocked: the ghost still works for this session.
  }
}
export function ghostAt(gh: GhostLap, ms: number) {
  const f = ms / GHOST_STEP;
  const i = Math.floor(f);
  const n = gh.frames.length / 3;
  if (ms <= 0 || i >= n - 1) return null;
  const u = f - i;
  const a = gh.frames.slice(i * 3, i * 3 + 6) as [number, number, number, number, number, number];
  let dh = a[5] - a[2];
  if (dh > Math.PI) dh -= 2 * Math.PI;
  if (dh < -Math.PI) dh += 2 * Math.PI;
  return { x: a[0] + (a[3] - a[0]) * u, z: a[1] + (a[4] - a[1]) * u, heading: a[2] + dh * u };
}
