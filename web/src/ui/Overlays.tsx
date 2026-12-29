"use client";
import { DoorOpen, Flag, Play, RotateCcw, WifiOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CARS, GRADES, GRADE_TIMES, formatLap } from "@apex/shared";
import { clearInput } from "@/game/input";
import { leaveRoom, sendReturn } from "@/game/net";
import { useGame } from "@/game/store";
import { exitToMenu, go } from "./actions";
import { DifficultyPicker, Swatch } from "./primitives";
import { QualityPicker, SoundButton, TimeOfDayPicker } from "./TopBar";

const KEYS: [string, string][] = [["W A S D / arrows", "Drive"], ["Space", "Handbrake drift, charges nitro"], ["Shift", "Nitro"], ["C", "Camera: driver's seat or chase"], ["R", "Reset to track"], ["Esc", "Pause"], ["Gamepad", "Stick and triggers, A nitro, X drift"]];

export function PauseMenu() {
  const race = useGame((s) => s.screen === "race");
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  const { set, runId } = useGame.getState();
  return (
    <div className="pointer-events-auto absolute inset-0 z-30 grid place-items-center overflow-y-auto bg-ink/45 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="pause-title" className="glass rise w-full max-w-[420px] p-6">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 id="pause-title" className="text-2xl font-bold [font-stretch:80%]">{race ? "Race menu" : "Paused"}</h2>
            {race && <p className="text-sm text-haze">The race keeps running.</p>}
          </div>
          <SoundButton />
        </div>
        <div className="space-y-2.5">
          <button ref={first} className="btn btn-primary w-full" onClick={() => set({ paused: false })}><Play size={18} /> Resume</button>
          {!race && <button className="btn btn-glass w-full" onClick={() => set({ paused: false, runId: runId + 1 })}><RotateCcw size={18} /> Restart race</button>}
          <button className="btn btn-glass w-full" onClick={exitToMenu}><DoorOpen size={18} /> {race ? "Leave race" : "Exit to menu"}</button>
        </div>
        <div className="mt-5 space-y-3">
          {!race && <DifficultyPicker />}
          {!race && <TimeOfDayPicker labels />}
          <QualityPicker />
        </div>
        <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm max-md:hidden">
          {KEYS.map(([k, v]) => <div key={k} className="contents"><dt className="font-semibold">{k}</dt><dd className="text-haze">{v}</dd></div>)}
        </dl>
      </div>
    </div>
  );
}

const ORDINAL = ["", "1st", "2nd", "3rd", "4th"];
const GRADE_COLOR = { S: "text-taxi", A: "text-sea", B: "text-[#7fb8ff]", C: "text-bone" } as const;

/** Solo finish. Waits a moment so the player sees themselves cross the line. */
export function SoloResults() {
  const r = useGame((s) => s.soloResult);
  const [show, setShow] = useState(false);
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!r) return;
    const t = setTimeout(() => setShow(true), 1400);
    return () => {
      clearTimeout(t);
      setShow(false);
    };
  }, [r]);
  useEffect(() => {
    if (show) first.current?.focus();
  }, [show]);
  if (!r || !show) return null;
  const record = r.previousMs === null || r.totalMs < r.previousMs;
  const next = GRADES[GRADES.indexOf(r.grade) - 1] as "S" | "A" | "B" | undefined;
  const lead = r.rows[0]!.ms;
  return (
    <div className="pointer-events-auto absolute inset-0 z-20 grid place-items-center overflow-y-auto bg-ink/45 p-4 short:p-2">
      <div role="dialog" aria-modal="true" aria-labelledby="result-title" className="glass rise w-full max-w-[560px] p-6 short:p-4">
        <div className="flex items-end justify-between gap-4">
          <div>
            <h2 id="result-title" className="text-[clamp(2.4rem,6vw,3.6rem)] font-black italic uppercase leading-[0.9] [font-stretch:62%] short:text-4xl">{r.place === 1 ? "You win" : `${ORDINAL[r.place]} place`}</h2>
            <p className="num mt-2 text-xl font-bold">{formatLap(r.totalMs)}{record && <span className="ml-3 text-base text-sea">New record</span>}</p>
          </div>
          <p className="text-center leading-none">
            <span className={`block text-[5.5rem] font-black italic leading-[0.8] [font-stretch:70%] short:text-6xl ${GRADE_COLOR[r.grade]}`} aria-label={`Grade ${r.grade}`}>{r.grade}</span>
          </p>
        </div>
        <p className="mt-2 text-sm text-haze">
          Best lap {formatLap(r.bestLapMs)}.{" "}
          {next ? `${next} grade needs ${formatLap(GRADE_TIMES[next])}.` : "Top grade."}
          {!record && ` Your record on ${r.difficulty} is ${formatLap(r.previousMs)}.`}
        </p>
        <ol className="num mt-4 short:mt-2">
          {r.rows.map((x, i) => (
            <li key={x.id} className={`flex items-center gap-2.5 border-t border-white/8 py-2 font-semibold short:py-1 ${x.you ? "text-taxi" : ""}`}>
              <span className="w-4 font-bold">{i + 1}</span>
              <Swatch carId={x.carId} livery={x.livery} />
              <span className="min-w-0 flex-1 truncate">{x.name}</span>
              <span>{i === 0 ? formatLap(x.ms) : `${x.estimated ? "about " : ""}+${((x.ms - lead) / 1000).toFixed(x.estimated ? 0 : 3)}`}</span>
            </li>
          ))}
        </ol>
        <div className="mt-4 space-y-2.5 short:mt-2 short:space-y-1.5">
          <DifficultyPicker />
          <div className="flex gap-2.5">
            <button ref={first} className="btn btn-primary flex-1" onClick={() => { clearInput(); useGame.getState().set({ runId: useGame.getState().runId + 1 }); }}><RotateCcw size={18} /> Race again</button>
            <button className="btn btn-glass" onClick={exitToMenu}><DoorOpen size={18} /> Menu</button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function PodiumPanel() {
  const room = useGame((s) => s.room);
  const me = useGame((s) => s.playerId);
  if (!room?.results) return null;
  const host = room.players.find((p) => p.id === me)?.isHost;
  const mine = room.results.find((r) => r.playerId === me);
  const winner = room.results.find((r) => r.position === 1 && !r.dnf);
  const lead = winner?.totalMs ?? 0;
  const line = !winner ? "Nobody finished" : mine === winner ? "You win" : mine && !mine.dnf ? `P${mine.position}. ${winner.name} wins` : `${winner.name} wins`;
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-between p-4 pt-16 md:p-8">
      <h2 className="rise text-center text-[clamp(2.4rem,6vw,5rem)] font-black italic uppercase leading-none drop-shadow-[0_3px_20px_rgba(12,5,18,.7)] [font-stretch:62%]">{line}</h2>
      <div className="glass rise pointer-events-auto w-full max-w-[640px] p-4 md:p-5" style={{ animationDelay: "200ms" }}>
        <table className="num w-full">
          <thead className="text-left text-sm text-haze"><tr><th className="w-8 font-medium">#</th><th className="font-medium">Driver</th><th className="text-right font-medium">Best lap</th><th className="text-right font-medium">Time</th></tr></thead>
          <tbody>
            {room.results.map((r) => (
              <tr key={r.playerId} className={`border-t border-white/8 ${r.playerId === me ? "text-taxi" : ""}`}>
                <td className="py-2 font-bold">{r.dnf ? "" : r.position}</td>
                <td className="font-semibold"><span className="flex items-center gap-2"><Swatch carId={r.carId} livery={r.livery} /><span className="max-w-40 truncate">{r.name}</span><span className="hidden text-sm font-normal text-haze sm:inline">{CARS[r.carId].name}</span></span></td>
                <td className="text-right">{formatLap(r.bestLapMs)}</td>
                <td className="text-right font-bold">{r.dnf || r.totalMs === null ? "DNF" : r.position === 1 ? formatLap(r.totalMs) : `+${((r.totalMs - lead) / 1000).toFixed(3)}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-4 flex gap-2.5">
          {host ? <button className="btn btn-primary flex-1" onClick={() => sendReturn()}><Flag size={18} /> Race again</button> : <p className="grid flex-1 place-items-center text-sm text-haze">Waiting for the host to go again</p>}
          <button className="btn btn-glass" onClick={() => { leaveRoom(); go("menu"); }}>Leave</button>
        </div>
      </div>
    </div>
  );
}

export function Reconnecting() {
  const on = useGame((s) => s.netStatus === "reconnecting" && !!s.room);
  return on ? <p role="status" className="glass absolute left-1/2 top-24 z-20 flex -translate-x-1/2 items-center gap-2 px-4 py-2.5 font-semibold"><WifiOff size={18} className="text-ember" /> Connection lost. Reconnecting…</p> : null;
}

export function Toasts() {
  const toasts = useGame((s) => s.toasts);
  // Clear of the results panel's buttons
  const results = useGame((s) => s.screen === "solo" && !!s.soloResult);
  return (
    <div aria-live="polite" className={`pointer-events-none absolute inset-x-0 z-50 flex flex-col gap-2 px-4 ${results ? "top-3 items-end" : "bottom-24 items-center pointer-coarse:bottom-56"}`}>
      {toasts.map((t) => (
        <p key={t.id} className="glass rise max-w-md !rounded-xl px-4 py-2.5 text-center font-semibold">
          <span className={t.tone === "good" ? "text-sea" : t.tone === "bad" ? "text-[#ff9a86]" : ""}>{t.text}</span>
        </p>
      ))}
    </div>
  );
}

export function Loading() {
  const ready = useGame((s) => s.ready);
  return (
    <div aria-hidden={ready} className={`absolute inset-0 z-60 grid place-items-center bg-ink transition-opacity duration-700 ${ready ? "pointer-events-none opacity-0" : ""}`}>
      <div className="text-center" role="status">
        <p className="text-7xl font-black italic uppercase leading-[0.82] tracking-[-0.015em] [font-stretch:58%]">Street Apex</p>
        <div className="relative mx-auto mt-6 w-64 overflow-hidden rounded-[2px]"><div className="taxi-strip" /><div className="absolute inset-y-0 w-1/3 bg-ink/70 [animation:sweep_1.3s_ease-in-out_infinite]" /></div>
        <p className="mt-4 text-haze">Clearing the road…</p>
      </div>
    </div>
  );
}
