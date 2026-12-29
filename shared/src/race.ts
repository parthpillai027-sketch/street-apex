import { TRACK_LENGTH, deltaS, wrapS } from "./track";

export const SECTORS = 3;
export const RACE_LAPS = 3;
const SECTOR_LENGTH = TRACK_LENGTH / SECTORS;

/** Faster than any car can go; used to reject impossible movement and lap times. */
export const SPEED_CEILING = 122;
export const MIN_LAP_MS = Math.round((TRACK_LENGTH / 100) * 1000);
export const MAX_LAP_MS = 15 * 60_000;

export interface LapTime {
  lapMs: number;
  sectors: number[];
}

export type LapEvent = { type: "sector"; index: number; ms: number } | { type: "lap"; lap: number; time: LapTime };

/**
 * Tracks unwrapped distance from the start line, so driving backwards over the
 * line undoes progress instead of scoring. Same code runs in browser and server.
 */
export class LapTracker {
  dist: number;
  /** distance of the next sector line still to be crossed */
  private next = SECTOR_LENGTH;
  private s: number;
  private t = 0;
  private sectorStart: number | null = null;
  private sectors: number[] = [];
  laps: LapTime[] = [];
  /** laps done before a mid-race resume, whose times are unknown here */
  private skipped = 0;

  /** startMs: when lap 1 began. null = timing starts when the line is crossed. */
  constructor(startS: number, startMs: number | null) {
    this.s = startS;
    this.dist = deltaS(0, startS);
    this.sectorStart = startMs;
  }

  /** Completed laps + 1, never below 1. */
  get lap() {
    return this.skipped + this.laps.length + 1;
  }
  /** When the last sector or finish line was crossed, on the same clock as update(). */
  get crossedAt() {
    return this.sectorStart ?? 0;
  }
  get timing() {
    return this.sectorStart !== null;
  }
  get currentSectors(): readonly number[] {
    return this.sectors;
  }
  get best(): LapTime | null {
    return this.laps.reduce<LapTime | null>((b, l) => (!b || l.lapMs < b.lapMs ? l : b), null);
  }
  currentLapMs(now: number): number {
    if (this.sectorStart === null) return 0;
    return Math.max(0, now - this.sectorStart + this.sectors.reduce((a, b) => a + b, 0));
  }

  /** Rejoin a race in progress at a distance the server vouches for. Display only from here on. */
  resume(dist: number, now: number) {
    const done = Math.max(0, Math.floor(dist / SECTOR_LENGTH));
    this.dist = dist;
    this.s = wrapS(dist);
    this.t = now;
    this.laps = [];
    this.skipped = Math.floor(done / SECTORS);
    this.sectors = Array<number>(done % SECTORS).fill(0);
    this.next = (done + 1) * SECTOR_LENGTH;
    this.sectorStart = now;
  }

  update(s: number, now: number): LapEvent[] {
    const d = deltaS(this.s, s);
    const from = this.dist;
    const t0 = this.t;
    this.s = s;
    this.dist += d;
    this.t = now;
    if (d <= 0) return [];
    // Interpolate the crossing time between the two updates.
    const at = (line: number) => t0 + ((line - from) / d) * (now - t0);
    const events: LapEvent[] = [];
    if (this.sectorStart === null && this.dist >= 0) this.sectorStart = from < 0 ? at(0) : now;
    while (this.dist >= this.next && this.sectorStart !== null) {
      const t = from <= this.next ? at(this.next) : now;
      const ms = Math.round(t - this.sectorStart);
      this.sectorStart = t;
      this.sectors.push(ms);
      this.next += SECTOR_LENGTH;
      events.push({ type: "sector", index: this.sectors.length - 1, ms });
      if (this.sectors.length === SECTORS) {
        const time = { lapMs: this.sectors.reduce((a, b) => a + b, 0), sectors: this.sectors };
        this.sectors = [];
        this.laps.push(time);
        events.push({ type: "lap", lap: this.skipped + this.laps.length, time });
      }
    }
    return events;
  }
}

/** Sanity rules for a submitted lap. Returns a reason, or null when plausible. */
export function lapProblem(lapMs: unknown, sectors: unknown): string | null {
  if (!Number.isInteger(lapMs) || !Array.isArray(sectors) || sectors.length !== SECTORS) return "Malformed lap";
  if (!sectors.every((x) => Number.isInteger(x) && x >= MIN_LAP_MS / SECTORS)) return "Impossible sector time";
  if ((lapMs as number) < MIN_LAP_MS || (lapMs as number) > MAX_LAP_MS) return "Impossible lap time";
  if (sectors.reduce((a: number, b: number) => a + b, 0) !== lapMs) return "Sectors do not add up";
  return null;
}

export function formatLap(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms)) return "--:--.---";
  const t = Math.max(0, Math.round(ms));
  const m = Math.floor(t / 60000);
  const s = Math.floor((t % 60000) / 1000);
  return `${m}:${String(s).padStart(2, "0")}.${String(t % 1000).padStart(3, "0")}`;
}

export const formatDelta = (ms: number) => `${ms < 0 ? "-" : "+"}${(Math.abs(ms) / 1000).toFixed(3)}`;
