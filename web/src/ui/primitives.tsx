"use client";
import { ArrowLeft } from "lucide-react";
import { useEffect, useRef } from "react";
import { CARS, DIFFICULTIES, type CarId } from "@apex/shared";
import { audio } from "@/game/audio";
import { useGame } from "@/game/store";
import { exitToMenu } from "./actions";

/** Calls fn every animation frame; for HUD text that must not re-render React. */
export function useRaf(fn: () => void) {
  const ref = useRef(fn);
  useEffect(() => {
    ref.current = fn;
  });
  useEffect(() => {
    let id = 0;
    const loop = () => {
      ref.current();
      id = requestAnimationFrame(loop);
    };
    id = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(id);
  }, []);
}

/** Side panel on wide screens, bottom sheet on phones; the 3D scene stays visible beside it. */
export function Panel({ title, children, onBack = exitToMenu, wide = false }: { title: string; children: React.ReactNode; onBack?: () => void; wide?: boolean }) {
  return (
    <section
      aria-label={title}
      className={`glass rise pointer-events-auto absolute inset-x-3 bottom-3 flex max-h-[58dvh] flex-col p-4 md:inset-x-auto md:bottom-8 md:left-8 md:top-24 md:max-h-none md:p-6 short:top-3 short:bottom-3 short:left-3 short:p-4 ${wide ? "md:w-[min(600px,72vw)]" : "md:w-[430px] short:w-[360px]"}`}
    >
      <header className="mb-4 flex shrink-0 items-center gap-3 short:mb-2">
        <button className="btn btn-glass !min-h-10 !px-2.5" onClick={onBack} aria-label="Back">
          <ArrowLeft size={20} />
        </button>
        <h2 className="text-2xl font-bold [font-stretch:80%]">{title}</h2>
      </header>
      {children}
    </section>
  );
}

export function Tabs<T extends string>({ value, options, onChange, label }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="flex shrink-0 gap-1 rounded-xl bg-black/30 p-1">
      {options.map((o) => (
        <button
          key={o.id}
          role="tab"
          aria-selected={value === o.id}
          onClick={() => onChange(o.id)}
          className={`min-h-9 flex-1 whitespace-nowrap rounded-lg px-3 text-sm font-semibold transition-colors ${value === o.id ? "bg-bone text-ink" : "text-haze hover:text-bone"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Two-tone livery chip. */
export function Swatch({ carId, livery, size = 14 }: { carId: CarId; livery: number; size?: number }) {
  const l = CARS[carId].liveries[livery] ?? CARS[carId].liveries[0];
  return <span aria-hidden className="inline-block shrink-0 rounded-[4px] ring-1 ring-white/25" style={{ width: size, height: size, background: `linear-gradient(135deg, ${l.body} 55%, ${l.accent} 55%)` }} />;
}


/** How good the computer drivers are in solo. */
export function DifficultyPicker() {
  const level = useGame((s) => s.difficulty);
  return (
    <div role="radiogroup" aria-label="Rivals" className="rise flex items-center gap-1 rounded-xl bg-ink/45 p-1 backdrop-blur-md">
      <span className="px-2.5 text-sm font-medium text-bone/80">Rivals</span>
      {DIFFICULTIES.map((d) => (
        <button
          key={d}
          role="radio"
          aria-checked={level === d}
          onClick={() => {
            audio.click();
            useGame.getState().set({ difficulty: d });
          }}
          className={`min-h-9 flex-1 rounded-lg px-2 text-sm font-semibold capitalize transition-colors ${level === d ? "bg-bone text-ink" : "text-bone/75 hover:text-bone"}`}
        >
          {d}
        </button>
      ))}
    </div>
  );
}
