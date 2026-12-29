import type { CarId } from "@apex/shared";
import { api } from "@/lib/api";
import { SOLO_SITE } from "@/lib/site";
import type { Profile } from "@/lib/api-types";
import { audio } from "@/game/audio";
import { clearInput } from "@/game/input";
import { disconnect, leaveRoom, sendCar } from "@/game/net";
import { useGame, type Screen } from "@/game/store";

export function adoptProfile(p: Profile | null) {
  const old = useGame.getState().profile;
  // The race server knows drivers by the token they connected with, so a new identity needs a new socket.
  if (old && (old.id !== p?.id || old.username !== p.username)) disconnect();
  if (!p) return useGame.getState().set({ profile: null });
  useGame.getState().set({ profile: p, carId: p.selectedCar, livery: p.liveries[p.selectedCar] });
}

let afterAuth: (() => void) | null = null;
/** Run now if there is a driver, otherwise ask for a name first. */
export function withProfile(fn: () => void) {
  const g = useGame.getState();
  if (SOLO_SITE || g.profile) return fn();
  afterAuth = fn;
  g.set({ authOpen: true });
}
export function authDone(p: Profile | null) {
  const next = afterAuth;
  afterAuth = null;
  if (p) adoptProfile(p);
  useGame.getState().set({ authOpen: false });
  if (p) next?.();
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;
export function chooseCar(carId: CarId, livery?: number) {
  const g = useGame.getState();
  const l = livery ?? g.profile?.liveries[carId] ?? 0;
  audio.click();
  g.set({ carId, livery: l, ...(g.profile ? { profile: { ...g.profile, selectedCar: carId, liveries: { ...g.profile.liveries, [carId]: l } } } : {}) });
  if (g.room) sendCar();
  if (!g.profile) return;
  // Flicking through cars should not send a request per click.
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    void api("/api/garage", { method: "PUT", body: { carId, livery: l } }).catch((e: Error) => g.toast(`Garage not saved: ${e.message}`, "bad"));
  }, 350);
}

export function go(screen: Screen) {
  audio.click();
  clearInput();
  useGame.getState().set({ screen, paused: false });
}
export function playSolo() {
  withProfile(() => {
    const g = useGame.getState();
    clearInput();
    g.set({ screen: "solo", paused: false, runId: g.runId + 1 });
  });
}
export function exitToMenu() {
  if (useGame.getState().room) leaveRoom();
  go("menu");
}
