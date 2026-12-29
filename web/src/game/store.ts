"use client";
import { create } from "zustand";
import { CARS, DIFFICULTIES, TIMES_OF_DAY, isCarId, type CarId, type Difficulty, type Grade, type LapTime, type RoomPlayer, type RoomSnapshot, type TimeOfDay } from "@apex/shared";
import type { Profile } from "@/lib/api-types";
import { SOLO_SITE } from "@/lib/site";

export type Screen = "menu" | "garage" | "leaderboard" | "controls" | "multiplayer" | "solo" | "race" | "podium";
export type Quality = "low" | "medium" | "high";
export type Toast = { id: number; text: string; tone: "info" | "good" | "bad" };

export interface SoloRow {
  id: string;
  name: string;
  carId: CarId;
  livery: number;
  ms: number;
  /** still driving when the player finished; time worked out from their pace so far */
  estimated: boolean;
  you: boolean;
}
export interface SoloResult {
  place: number;
  totalMs: number;
  bestLapMs: number;
  grade: Grade;
  difficulty: Difficulty;
  rows: SoloRow[];
  /** fastest race on this level before this one */
  previousMs: number | null;
}

interface GameState {
  ready: boolean;
  profile: Profile | null;
  profileLoaded: boolean;
  screen: Screen;
  carId: CarId;
  livery: number;
  timeOfDay: TimeOfDay;
  quality: Quality;
  autoQuality: boolean;
  camera: "chase" | "cockpit";
  difficulty: Difficulty;
  muted: boolean;
  paused: boolean;
  authOpen: boolean;
  /** bumps to restart a solo run from the grid */
  runId: number;
  room: RoomSnapshot | null;
  playerId: string | null;
  netStatus: "offline" | "connecting" | "online" | "reconnecting";
  soloLaps: LapTime[];
  /** the computer drivers in a solo run */
  rivals: RoomPlayer[];
  /** set once the player takes the flag in solo */
  soloResult: SoloResult | null;
  toasts: Toast[];
  set: (patch: Partial<GameState>) => void;
  toast: (text: string, tone?: Toast["tone"]) => void;
}

let toastId = 0;

export const useGame = create<GameState>((set, get) => ({
  ready: false,
  profile: null,
  profileLoaded: false,
  screen: "menu",
  carId: "malabar",
  livery: 0,
  timeOfDay: "dusk",
  quality: "high",
  autoQuality: true,
  camera: "cockpit",
  difficulty: "medium",
  muted: false,
  paused: false,
  authOpen: false,
  runId: 0,
  room: null,
  playerId: null,
  netStatus: "offline",
  soloLaps: [],
  rivals: [],
  soloResult: null,
  toasts: [],
  set,
  toast: (text, tone = "info") => {
    const id = ++toastId;
    set({ toasts: [...get().toasts.slice(-2), { id, text, tone }] });
    setTimeout(() => set({ toasts: get().toasts.filter((t) => t.id !== id) }), 4200);
  },
}));

/** Everyone on the track: the room online, the computer drivers in solo. */
export const field = (s: Pick<GameState, "screen" | "room" | "rivals">): RoomPlayer[] => (s.screen === "solo" ? s.rivals : s.room?.players ?? NOBODY);
const NOBODY: RoomPlayer[] = [];

const PREFS = "apex-prefs";
export function loadPrefs() {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS) ?? "{}") as Partial<GameState> & { view?: GameState["camera"] };
    const s = useGame.getState();
    s.set({
      // Saved settings can name a time of day that no longer exists
      timeOfDay: TIMES_OF_DAY.find((t) => t === p.timeOfDay) ?? s.timeOfDay,
      // Saved as "view": the older "camera" was written before the driver's seat became the default
      camera: p.view ?? s.camera,
      difficulty: DIFFICULTIES.find((d) => d === p.difficulty) ?? s.difficulty,
      muted: p.muted ?? s.muted,
      // The full game keeps these in the driver's profile
      ...(SOLO_SITE && isCarId(p.carId) ? { carId: p.carId, livery: CARS[p.carId].liveries[p.livery ?? 0] ? (p.livery ?? 0) : 0 } : {}),
      ...(p.autoQuality === false && p.quality ? { quality: p.quality, autoQuality: false } : {}),
    });
  } catch {
    // Private mode or corrupt prefs: defaults are fine.
  }
  return useGame.subscribe((s, prev) => {
    // The room owner's time of day is not this player's preference.
    if (s.room || (s.timeOfDay === prev.timeOfDay && s.camera === prev.camera && s.difficulty === prev.difficulty && s.muted === prev.muted && s.quality === prev.quality && s.autoQuality === prev.autoQuality && s.carId === prev.carId && s.livery === prev.livery)) return;
    const { timeOfDay, camera: view, difficulty, muted, quality, autoQuality, carId, livery } = s;
    try {
      localStorage.setItem(PREFS, JSON.stringify({ timeOfDay, view, difficulty, muted, quality, autoQuality, carId, livery }));
    } catch {}
  });
}
