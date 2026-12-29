"use client";
import { useSyncExternalStore, useState } from "react";
import { go } from "./actions";
import { Panel, Tabs } from "./primitives";

type Device = "keyboard" | "gamepad" | "touch";
type Row = { does: string; keys: string[]; note?: string };

const CONTROLS: Record<Device, Row[]> = {
  keyboard: [
    { does: "Accelerate", keys: ["W", "↑"] },
    { does: "Brake and reverse", keys: ["S", "↓"] },
    { does: "Steer", keys: ["A", "D", "←", "→"] },
    { does: "Drift", keys: ["Space"], note: "Slide through a corner to charge nitro" },
    { does: "Nitro", keys: ["Shift"], note: "Hold for a burst of speed" },
    { does: "Change camera", keys: ["C"], note: "Driver's seat or behind the car" },
    { does: "Reset to track", keys: ["R"] },
    { does: "Pause", keys: ["Esc", "P"] },
    { does: "Sound on or off", keys: ["M"] },
  ],
  gamepad: [
    { does: "Accelerate", keys: ["Right trigger"] },
    { does: "Brake and reverse", keys: ["Left trigger"] },
    { does: "Steer", keys: ["Left stick", "D-pad"] },
    { does: "Drift", keys: ["X", "Right bumper"], note: "Slide through a corner to charge nitro" },
    { does: "Nitro", keys: ["A"], note: "Hold for a burst of speed" },
    { does: "Change camera", keys: ["Y"], note: "Driver's seat or behind the car" },
    { does: "Reset to track", keys: ["Back"] },
    { does: "Pause", keys: ["Start"] },
  ],
  touch: [
    { does: "Steer", keys: ["‹", "›"], note: "Left side of the screen" },
    { does: "Accelerate", keys: ["Gas"] },
    { does: "Brake and reverse", keys: ["Brake"] },
    { does: "Drift", keys: ["Drift"], note: "Slide through a corner to charge nitro" },
    { does: "Nitro", keys: ["Nitro"], note: "Hold for a burst of speed" },
    { does: "Change camera", keys: ["Camera icon"], note: "Driver's seat or behind the car" },
    { does: "Reset to track", keys: ["Round arrow"] },
  ],
};

const COARSE = "(pointer: coarse)";
const useTouchScreen = () =>
  useSyncExternalStore(
    (fn) => {
      const q = matchMedia(COARSE);
      q.addEventListener("change", fn);
      return () => q.removeEventListener("change", fn);
    },
    () => matchMedia(COARSE).matches,
    () => false,
  );

export function Controls() {
  const touch = useTouchScreen();
  const [picked, setPicked] = useState<Device | null>(null);
  const device = picked ?? (touch ? "touch" : "keyboard");
  return (
    <Panel title="Controls" onBack={() => go("menu")}>
      <Tabs label="Controls for" value={device} onChange={setPicked} options={[{ id: "keyboard", label: "Keyboard" }, { id: "gamepad", label: "Gamepad" }, { id: "touch", label: "Touch" }]} />
      <dl className="mt-3 min-h-0 flex-1 overflow-y-auto pr-1">
        {CONTROLS[device].map((r) => (
          <div key={r.does} className="flex min-h-12 items-center justify-between gap-4 border-t border-white/8 py-2 first:border-t-0">
            <dt className="leading-tight">
              <span className="block font-semibold">{r.does}</span>
              {r.note && <span className="block text-sm text-haze">{r.note}</span>}
            </dt>
            <dd className="flex shrink-0 flex-wrap justify-end gap-1.5">
              {r.keys.map((k) => (
                <kbd key={k} className="grid h-8 min-w-8 place-items-center rounded-lg border border-b-[3px] border-white/22 bg-black/40 px-2 font-sans text-sm font-bold">{k}</kbd>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}
