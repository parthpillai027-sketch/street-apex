import type { CarInput } from "@apex/shared";

type Action = "gas" | "brake" | "left" | "right" | "drift" | "nitro";
const KEYS: Record<string, Action> = {
  KeyW: "gas", ArrowUp: "gas", KeyS: "brake", ArrowDown: "brake", KeyA: "left", ArrowLeft: "left",
  KeyD: "right", ArrowRight: "right", Space: "drift", ShiftLeft: "nitro", ShiftRight: "nitro",
};
const down = new Set<string>();
/** On-screen buttons write here. */
export const touch = { gas: false, brake: false, left: false, right: false, drift: false, nitro: false };

const held = (a: Action) => touch[a] || [...down].some((k) => KEYS[k] === a);

export function readInput(): CarInput {
  return {
    throttle: held("gas") ? 1 : 0,
    brake: held("brake") ? 1 : 0,
    steer: (held("left") ? 1 : 0) - (held("right") ? 1 : 0),
    handbrake: held("drift"),
    nitro: held("nitro"),
  };
}

export function clearInput() {
  down.clear();
  for (const k of Object.keys(touch) as Action[]) touch[k] = false;
}

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.tagName === "INPUT" || t.isContentEditable);

/** onPress fires once per key press for non-driving keys. driving() gates preventDefault so menus keep native keys. */
export function bindKeyboard(driving: () => boolean, onPress: (code: string) => void) {
  const kd = (e: KeyboardEvent) => {
    if (typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (KEYS[e.code]) {
      down.add(e.code);
      if (driving()) e.preventDefault();
    } else if (!e.repeat) onPress(e.code);
  };
  const ku = (e: KeyboardEvent) => down.delete(e.code);
  window.addEventListener("keydown", kd);
  window.addEventListener("keyup", ku);
  window.addEventListener("blur", clearInput);
  return () => {
    window.removeEventListener("keydown", kd);
    window.removeEventListener("keyup", ku);
    window.removeEventListener("blur", clearInput);
  };
}
