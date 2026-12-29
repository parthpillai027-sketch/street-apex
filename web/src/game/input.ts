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

/** Keys and touch buttons are on or off; a gamepad steers, brakes and accelerates by degrees. */
export function readInput(): CarInput {
  const keys = (held("left") ? 1 : 0) - (held("right") ? 1 : 0);
  return {
    throttle: held("gas") ? 1 : pad.throttle,
    brake: held("brake") ? 1 : pad.brake,
    steer: keys || pad.steer,
    handbrake: held("drift") || pad.drift,
    nitro: held("nitro") || pad.nitro,
  };
}

const pad = { throttle: 0, brake: 0, steer: 0, drift: false, nitro: false };
/** Standard mapping: left stick, triggers, A nitro, X or right bumper drift, Y camera, Back reset, Start pause */
const PAD_KEYS: [number, string][] = [[3, "KeyC"], [8, "KeyR"], [9, "Escape"]];
const padDown = new Set<number>();
let press: (code: string) => void = () => {};
const curve = (x: number) => {
  const a = Math.max(0, (Math.abs(x) - 0.12) / 0.88);
  return Math.sign(x) * a ** 1.5;
};
export function pollPad() {
  const p = navigator.getGamepads?.().find((g) => g?.connected && g.mapping === "standard");
  if (!p) {
    Object.assign(pad, { throttle: 0, brake: 0, steer: 0, drift: false, nitro: false });
    return;
  }
  const b = (i: number) => p.buttons[i]?.value ?? 0;
  pad.throttle = b(7) > 0.05 ? b(7) : 0;
  pad.brake = b(6) > 0.05 ? b(6) : 0;
  pad.steer = -curve(p.axes[0] ?? 0) || (b(14) > 0.5 ? 1 : 0) - (b(15) > 0.5 ? 1 : 0);
  pad.nitro = b(0) > 0.5;
  pad.drift = b(2) > 0.5 || b(5) > 0.5;
  for (const [i, code] of PAD_KEYS) {
    if (b(i) <= 0.5) padDown.delete(i);
    else if (!padDown.has(i)) {
      padDown.add(i);
      press(code);
    }
  }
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
  press = onPress;
  window.addEventListener("keydown", kd);
  window.addEventListener("keyup", ku);
  window.addEventListener("blur", clearInput);
  return () => {
    press = () => {};
    window.removeEventListener("keydown", kd);
    window.removeEventListener("keyup", ku);
    window.removeEventListener("blur", clearInput);
  };
}
