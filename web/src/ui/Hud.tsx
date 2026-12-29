"use client";
import { Pause, RotateCcw, Video } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { CARS, RACE_LAPS, SECTORS, TRACK, formatDelta, formatLap, gearbox, kmh, trackPoint } from "@apex/shared";
import { touch } from "@/game/input";
import { rt } from "@/game/runtime";
import { requestReset } from "@/game/Simulation";
import { useGame } from "@/game/store";
import { useRaf } from "./primitives";

const LEDS = 12;
const ledColor = (i: number) => (i < 5 ? "#36e07f" : i < 9 ? "#ff4338" : "#b56bff");
const toggleCamera = () => {
  const g = useGame.getState();
  g.set({ camera: g.camera === "chase" ? "cockpit" : "chase" });
};

export function Hud() {
  const race = useGame((s) => s.screen === "race");
  return (
    <div className="num pointer-events-none absolute inset-0 select-none [text-shadow:0_1px_10px_rgba(12,5,18,.75)]">
      <SpeedLines />
      {race ? <Standing /> : null}
      <Timing race={race} />
      <Minimap />
      <Speedo />
      <Countdown />
      <WrongWay />
      <TouchControls />
      <div className="pointer-events-auto absolute left-3 top-3 flex gap-2 md:left-6 md:top-6">
        <button className="btn btn-glass !min-h-11 !px-3 backdrop-blur-md" aria-label="Pause" onClick={() => useGame.getState().set({ paused: true })}><Pause size={19} /></button>
        <button className="btn btn-glass !min-h-11 !px-3 backdrop-blur-md md:!hidden" aria-label="Switch camera" onClick={toggleCamera}><Video size={19} /></button>
        <button className="btn btn-glass !min-h-11 !px-3 backdrop-blur-md md:!hidden" aria-label="Reset to track" onClick={requestReset}><RotateCcw size={19} /></button>
      </div>
    </div>
  );
}

/** Radial streaks that fade in with nitro. */
function SpeedLines() {
  const ref = useRef<HTMLDivElement>(null);
  const a = useRef(0);
  useRaf(() => {
    const want = rt.car.nitroOn ? 0.5 : Math.max(0, (rt.car.forward - 86) / 40);
    a.current += (want - a.current) * 0.12;
    if (ref.current) {
      ref.current.style.opacity = a.current.toFixed(3);
      ref.current.style.transform = `rotate(${Math.floor(performance.now() / 45) * 37}deg) scale(1.6)`;
    }
  });
  return (
    <div className="absolute inset-0 overflow-hidden motion-reduce:hidden" style={{ maskImage: "radial-gradient(ellipse at 50% 46%, transparent 38%, #000 95%)", WebkitMaskImage: "radial-gradient(ellipse at 50% 46%, transparent 38%, #000 95%)" }}>
      <div ref={ref} className="absolute inset-[-40%] opacity-0" style={{ background: "repeating-conic-gradient(from 0deg, transparent 0deg 2.1deg, rgba(255,244,226,.5) 2.3deg 2.5deg, transparent 2.7deg 5.3deg, rgba(255,244,226,.3) 5.4deg 5.6deg, transparent 5.8deg 7deg)" }} />
    </div>
  );
}

function Standing() {
  const room = useGame((s) => s.room);
  const me = useGame((s) => s.playerId);
  const pos = useRef<HTMLSpanElement>(null);
  const [order, setOrder] = useState<number[]>([]);
  useRaf(() => {
    if (pos.current) pos.current.textContent = String(rt.position);
    const list = [{ slot: rt.slot, p: rt.position }, ...[...rt.remotes.values()].map((r) => ({ slot: r.slot, p: r.info?.position ?? 9 }))].sort((a, b) => a.p - b.p).map((x) => x.slot);
    if (list.join() !== order.join()) setOrder(list);
  });
  const total = room?.players.length ?? 1;
  return (
    <div className="absolute left-3 top-32 md:left-6 md:top-21 short:top-18">
      <p className="flex items-end leading-none" aria-label="Position">
        <span ref={pos} className="text-[clamp(3.6rem,7vw,5.6rem)] font-black italic leading-[0.8] [font-stretch:70%]">{rt.position}</span>
        <span className="mb-0.5 ml-2 text-2xl font-bold text-bone/75">/{total}</span>
      </p>
      <ol className="mt-4 hidden space-y-1 md:block short:hidden">
        {order.map((slot, i) => {
          const p = room?.players.find((x) => x.slot === slot);
          if (!p) return null;
          return (
            <li key={slot} className={`flex items-center gap-2 text-[0.95rem] font-semibold ${p.id === me ? "text-taxi" : p.connected ? "" : "opacity-50"}`}>
              <span className="w-4 text-right">{i + 1}</span>
              <span className="h-4 w-1 rounded-full" style={{ background: CARS[p.carId].liveries[p.livery]!.glow }} />
              <span className="max-w-36 truncate">{p.name}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Timing({ race }: { race: boolean }) {
  const now = useRef<HTMLSpanElement>(null);
  const lap = useRef<HTMLSpanElement>(null);
  const [split, setSplit] = useState<{ key: number; text: string; good: boolean } | null>(null);
  const [sectors, setSectors] = useState<{ ms: number; good: boolean | null }[]>([]);
  const laps = useGame((s) => s.soloLaps);
  const personal = useGame((s) => s.profile?.bestLapMs ?? null);
  const best = laps.reduce<number | null>((b, l) => (b === null || l.lapMs < b ? l.lapMs : b), personal);

  useRaf(() => {
    if (now.current) now.current.textContent = formatLap(race ? Math.max(0, rt.finished ? rt.tracker.laps.reduce((a, l) => a + l.lapMs, 0) : rt.clock) : rt.tracker.currentLapMs(rt.clock));
    if (lap.current) lap.current.textContent = race ? (rt.finished ? "Finished" : `Lap ${Math.min(RACE_LAPS, rt.tracker.lap)}/${RACE_LAPS}`) : rt.tracker.timing ? `Lap ${rt.tracker.lap}` : "Out lap";
    for (const e of rt.events.splice(0)) {
      const ref = rt.ghost?.sectors;
      if (e.type === "sector") {
        const d = !race && ref ? e.ms - ref[e.index]! : null;
        setSectors((s) => [...(e.index === 0 ? [] : s), { ms: e.ms, good: d === null ? null : d <= 0 }]);
        if (e.index < SECTORS - 1 && d !== null) setSplit({ key: performance.now(), text: formatDelta(d), good: d <= 0 });
      } else setSplit({ key: performance.now(), text: formatLap(e.time.lapMs), good: best === null || e.time.lapMs <= best });
    }
  });
  return (
    <div className="absolute left-1/2 top-3 -translate-x-1/2 text-center max-md:left-3 max-md:top-17 max-md:translate-x-0 max-md:text-left md:top-6 short:top-2">
      <p className="text-sm font-semibold text-bone/85"><span ref={lap} /></p>
      <p className="text-[clamp(1.7rem,3.2vw,2.5rem)] font-extrabold leading-none [font-stretch:85%]"><span ref={now} aria-label="Time" /></p>
      <div className="mt-2 flex justify-center gap-1.5 max-md:hidden" aria-label="Sectors">
        {Array.from({ length: SECTORS }, (_, i) => {
          const s = sectors[i];
          return (
            <span key={i} className={`w-16 rounded-md py-0.5 text-sm font-semibold ${!s ? "bg-ink/60 text-bone/70" : s.good === null ? "bg-taxi text-ink [text-shadow:none]" : s.good ? "bg-sea text-ink [text-shadow:none]" : "bg-ember text-ink [text-shadow:none]"}`}>
              {s ? (s.ms / 1000).toFixed(2) : `S${i + 1}`}
            </span>
          );
        })}
      </div>
      {!race && best !== null && <p className="mt-1.5 text-sm font-medium text-bone/85">Best {formatLap(best)}</p>}
      {split && <p key={split.key} className={`pop mt-2 text-3xl font-extrabold [animation-duration:2.4s] ${split.good ? "text-sea" : "text-[#ff9478]"}`}>{split.text}</p>}
    </div>
  );
}

function Minimap() {
  const { d, box, start } = useMemo(() => {
    const S = TRACK.samples;
    const xs = S.map((p) => p.x);
    const zs = S.map((p) => p.z);
    const pad = 70;
    const box = [Math.min(...xs) - pad, Math.min(...zs) - pad, Math.max(...xs) - Math.min(...xs) + pad * 2, Math.max(...zs) - Math.min(...zs) + pad * 2];
    const a = trackPoint(0, -44);
    const b = trackPoint(0, 44);
    return { d: `M${S.filter((_, i) => i % 6 === 0).map((p) => `${p.x.toFixed(0)} ${p.z.toFixed(0)}`).join("L")}Z`, box, start: `M${a.x} ${a.z}L${b.x} ${b.z}` };
  }, []);
  const room = useGame((s) => s.room);
  const carId = useGame((s) => s.carId);
  const livery = useGame((s) => s.livery);
  const dots = useRef(new Map<number, SVGCircleElement>());
  const me = useRef<SVGGElement>(null);
  const ghost = useRef<SVGCircleElement>(null);
  const slot = room?.players.find((p) => p.id === useGame.getState().playerId)?.slot;
  useRaf(() => {
    me.current?.setAttribute("transform", `translate(${rt.view.x} ${rt.view.z}) rotate(${180 - (rt.view.heading * 180) / Math.PI})`);
    dots.current.forEach((el, s) => {
      const v = rt.remotes.get(s)?.view;
      if (v) {
        el.setAttribute("cx", String(v.x));
        el.setAttribute("cy", String(v.z));
      }
      el.style.opacity = v ? "1" : "0";
    });
    if (ghost.current) {
      ghost.current.style.opacity = rt.ghostView ? "0.6" : "0";
      if (rt.ghostView) {
        ghost.current.setAttribute("cx", String(rt.ghostView.x));
        ghost.current.setAttribute("cy", String(rt.ghostView.z));
      }
    }
  });
  return (
    <svg viewBox={box.join(" ")} className="absolute right-3 top-3 h-[24vh] max-h-60 min-h-32 drop-shadow-[0_2px_8px_rgba(12,5,18,.7)] md:right-6 md:top-6 md:h-[34vh]" role="img" aria-label="Track map">
      <path d={d} fill="rgba(20,13,28,.35)" stroke="rgba(20,13,28,.65)" strokeWidth={44} strokeLinejoin="round" />
      <path d={d} fill="none" stroke="#fff4e2" strokeWidth={17} strokeLinejoin="round" />
      <path d={start} stroke="#ffc61a" strokeWidth={14} />
      <circle ref={ghost} r={34} fill="#9fe8ff" opacity={0} />
      {room?.players.filter((p) => p.slot !== slot).map((p) => (
        <circle key={p.slot} ref={(el) => void (el ? dots.current.set(p.slot, el) : dots.current.delete(p.slot))} r={42} fill={CARS[p.carId].liveries[p.livery]!.glow} stroke="#140d1c" strokeWidth={9} />
      ))}
      <g ref={me}><path d="M0 -78L54 56L0 28L-54 56Z" fill={CARS[carId].liveries[livery]!.glow} stroke="#140d1c" strokeWidth={9} strokeLinejoin="round" /></g>
    </svg>
  );
}

function Speedo() {
  const speed = useRef<HTMLSpanElement>(null);
  const gear = useRef<HTMLSpanElement>(null);
  const leds = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const tow = useRef<HTMLParagraphElement>(null);
  useRaf(() => {
    const c = rt.car;
    const g = gearbox(rt.spec, c.forward);
    if (speed.current) speed.current.textContent = String(Math.round(kmh(Math.abs(c.forward))));
    if (gear.current) gear.current.textContent = g.gear < 0 ? "R" : g.gear === 0 ? "N" : String(g.gear);
    const lit = Math.round(Math.max(0, (g.rpm - 0.3) / 0.7) * LEDS);
    [...(leds.current?.children ?? [])].forEach((el, i) => ((el as HTMLElement).style.opacity = i < lit ? "1" : "0.18"));
    if (bar.current) {
      bar.current.style.transform = `scaleX(${c.nitro.toFixed(3)})`;
      bar.current.style.filter = c.nitroOn ? "brightness(1.7)" : "none";
    }
    if (tow.current) tow.current.style.opacity = c.slipstream > 0.25 ? "1" : "0";
  });
  return (
    <div className="absolute bottom-6 right-6 w-[248px] pointer-coarse:bottom-31 pointer-coarse:left-3 pointer-coarse:right-auto pointer-coarse:origin-bottom-left pointer-coarse:scale-[0.62]">
      <p ref={tow} className="mb-1 text-right text-sm font-bold text-sea opacity-0 transition-opacity">Slipstream</p>
      <div ref={leds} className="mb-1.5 flex gap-1" aria-hidden>{Array.from({ length: LEDS }, (_, i) => <span key={i} className="h-1.5 flex-1 rounded-full opacity-20" style={{ background: ledColor(i) }} />)}</div>
      <div className="flex items-end justify-between">
        <span ref={gear} aria-label="Gear" className="grid size-14 place-items-center rounded-xl bg-ink/55 text-4xl font-extrabold text-taxi" />
        <p className="text-right leading-none">
          <span ref={speed} className="text-[5.4rem] font-black italic leading-[0.76] [font-stretch:68%]" />
          <span className="ml-1.5 text-sm font-semibold text-bone/80">KM/H</span>
        </p>
      </div>
      <div className="mt-3 h-3 overflow-hidden rounded-full bg-ink/60 ring-1 ring-white/20" aria-label="Nitro">
        <div ref={bar} className="h-full origin-left rounded-full bg-gradient-to-r from-[#2a9df4] to-[#7ff0ff]" />
      </div>
      <p className="mt-1 text-right text-sm font-semibold text-bone/80 max-md:hidden">Nitro</p>
    </div>
  );
}

function Countdown() {
  const [n, setN] = useState<number | null>(null);
  useRaf(() => {
    const t = Math.ceil(-rt.clock / 1000);
    const next = !rt.live ? null : t > 0 ? Math.min(3, t) : rt.clock < 900 ? 0 : null;
    if (next !== n) setN(next);
  });
  if (n === null) return null;
  return (
    <div className="absolute inset-0 grid place-items-center" aria-live="assertive">
      <span key={n} className={`pop mb-[16vh] text-[clamp(8rem,22vw,16rem)] font-black italic leading-none [font-stretch:62%] ${n === 0 ? "text-sea" : "text-bone"}`}>{n === 0 ? "GO" : n}</span>
    </div>
  );
}

function WrongWay() {
  const [on, setOn] = useState(false);
  useRaf(() => {
    const next = rt.wrongWay > 1;
    if (next !== on) setOn(next);
  });
  return on ? <p role="alert" className="absolute inset-x-0 top-[34%] mx-auto w-fit rounded-xl bg-ember px-5 py-2 text-xl font-extrabold text-ink [text-shadow:none]">Wrong way. Press R to reset.</p> : null;
}

function TouchControls() {
  const bind = (k: keyof typeof touch) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      touch[k] = true;
    },
    onPointerUp: () => void (touch[k] = false),
    onPointerCancel: () => void (touch[k] = false),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });
  const cls = "grid place-items-center rounded-2xl border border-white/25 bg-ink/35 font-bold backdrop-blur-sm active:bg-white/30 touch-none";
  return (
    <div className="pointer-events-auto absolute inset-x-3 bottom-4 hidden items-end justify-between pointer-coarse:flex">
      <div className="flex gap-2">
        <button aria-label="Steer left" className={`${cls} h-24 w-[4.6rem] text-3xl`} {...bind("left")}>‹</button>
        <button aria-label="Steer right" className={`${cls} h-24 w-[4.6rem] text-3xl`} {...bind("right")}>›</button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button className={`${cls} h-13 w-18 text-sm text-[#7ff0ff]`} {...bind("nitro")}>Nitro</button>
        <button className={`${cls} h-13 w-18 text-sm`} {...bind("drift")}>Drift</button>
        <button className={`${cls} h-18 w-18 text-sm`} {...bind("brake")}>Brake</button>
        <button className={`${cls} h-18 w-18 text-sm text-taxi`} {...bind("gas")}>Gas</button>
      </div>
    </div>
  );
}
