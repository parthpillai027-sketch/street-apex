"use client";
import { useEffect, useRef, useState } from "react";
import { CARS, paceMs, type CarId } from "@apex/shared";
import { rt } from "@/game/runtime";
import { field, useGame } from "@/game/store";
import { useRaf } from "./primitives";

interface Row {
  id: string;
  rank: number;
  name: string;
  color: string;
  you: boolean;
  dim?: boolean;
  /** right-hand column: a gap to you, or a lap time */
  note: string;
}
interface Table {
  title: string;
  rank: number | null;
  total: string;
  rows: Row[];
}

const REFRESH_MS = 200;
const gap = (ms: number, digits: number) => `${ms < 0 ? "\u2212" : "+"}${(Math.abs(ms) / 1000).toFixed(digits)}`;

/** The leader, then whoever is closest to you. */
function crop(rows: Row[], size: number) {
  if (rows.length <= size) return rows;
  const me = rows.findIndex((r) => r.you);
  const lead = size > 3 ? 1 : 0;
  const n = size - lead;
  const from = Math.max(lead, Math.min(rows.length - n, me - Math.ceil((n - 1) / 2)));
  return [...rows.slice(0, lead), ...rows.slice(from, from + n)];
}

interface Car {
  id: string;
  name: string;
  color: string;
  you: boolean;
  dim?: boolean;
  place: number;
  dist: number;
  done: boolean;
}

function onTrack(): Car[] {
  const g = useGame.getState();
  const others = field(g).filter((p) => p.id !== g.playerId || g.screen === "solo");
  const color = (p: { carId: CarId; livery: number }) => CARS[p.carId].liveries[p.livery]!.glow;
  const me = { you: true, place: rt.position, dist: rt.tracker.dist, done: rt.finished };
  if (g.screen === "solo") {
    return [
      { id: "you", name: g.profile?.username ?? "You", color: color(g), ...me },
      ...rt.rivals.flatMap((r) => {
        const p = others.find((x) => x.slot === r.slot);
        const done = r.finish !== null;
        // After the flag the order is the finishing order, not who has driven furthest since
        const row = g.soloResult?.rows.findIndex((x) => x.id === g.rivals.find((p) => p.slot === r.slot)?.id) ?? -1;
        const ahead = r.tracker.dist > rt.tracker.dist;
        return p ? [{ id: p.id, name: p.name, color: color(p), you: false, dist: r.tracker.dist, done, place: row >= 0 ? row + 1 : 1 + Number(!ahead) + rt.rivals.filter((o) => o.tracker.dist > r.tracker.dist).length }] : [];
      }),
    ];
  }
  const mine = g.room?.players.find((p) => p.id === g.playerId);
  return [
    ...(mine ? [{ id: mine.id, name: mine.name, color: color(mine), dim: !mine.connected, ...me }] : []),
    ...others.flatMap((p) => {
      const info = rt.remotes.get(p.slot)?.info;
      return info ? [{ id: p.id, name: p.name, color: color(p), you: false, dim: !p.connected, place: info.position, dist: info.dist, done: info.finished }] : [];
    }),
  ];
}

function standings(): Table {
  const cars = onTrack().sort((a, b) => a.place - b.place || Number(b.you) - Number(a.you));
  const mine = paceMs(rt.tracker.dist);
  const rows = cars.map((c, i): Row => {
    const d = mine - paceMs(c.dist);
    // The order is settled elsewhere; keep the sign in step with it between updates.
    const signed = c.place < rt.position ? Math.min(d, 0) : Math.max(d, 0);
    return { id: c.id, rank: i + 1, name: c.name, you: c.you, dim: c.dim, color: c.color, note: c.done ? "Finished" : c.you || rt.clock < 0 || rt.finished ? "" : gap(signed, 1) };
  });
  return { title: "Race", rank: rows.find((r) => r.you)?.rank ?? null, total: String(cars.length), rows };
}

/** Live running order of the cars on the track, with the gap to each. */
export function RankTable() {
  const [table, setTable] = useState<Table | null>(null);
  const last = useRef(0);
  const shown = useRef("");

  useEffect(() => {
    // Builds the pace curve during the countdown rather than mid-corner.
    paceMs(0);
  }, []);

  useRaf(() => {
    const t = performance.now();
    if (t - last.current < REFRESH_MS) return;
    last.current = t;
    const full = standings();
    const roomy = window.innerWidth >= 640 && window.innerHeight > 560;
    const next = { ...full, rows: crop(full.rows, roomy ? 6 : 3) };
    const key = JSON.stringify(next);
    if (key === shown.current) return;
    shown.current = key;
    setTable(next);
  });

  if (!table) return null;
  return (
    <section aria-label="Ranking" className="absolute left-3 top-31 w-52 md:left-6 md:top-21 md:w-64 short:left-17 short:top-2 short:w-48">
      <p className="flex items-end justify-between leading-none">
        <span className="flex items-end">
          <span key={table.rank ?? 0} className="text-3xl font-black italic leading-[0.8] [font-stretch:70%] md:text-[4.4rem] short:text-2xl">{table.rank ?? "\u2013"}</span>
          <span className="ml-1.5 text-sm font-bold text-bone/75 md:mb-0.5 md:text-2xl short:text-sm">/{table.total}</span>
        </span>
        <span className="text-xs font-semibold text-bone/85 md:text-sm short:text-xs">{table.title}</span>
      </p>
      <ol className="mt-1.5 overflow-hidden rounded-lg bg-ink/70 text-xs md:mt-3 md:text-[0.95rem] short:mt-1 short:text-xs">
        {table.rows.map((r, i) => (
          <li
            key={r.id}
            className={`flex h-5.5 items-center gap-2 px-2 font-semibold md:h-7.5 md:px-2.5 short:h-5.5 ${r.you ? "bg-taxi text-ink [text-shadow:none]" : r.dim ? "opacity-50" : ""} ${i && r.rank !== table.rows[i - 1]!.rank + 1 ? "border-t border-white/35" : ""}`}
          >
            <span className="w-4.5 shrink-0 text-right">{r.rank}</span>
            <span className="h-3.5 w-1 shrink-0 rounded-full" style={{ background: r.you ? "#140d1c" : r.color }} />
            <span className="min-w-0 flex-1 truncate">{r.name}</span>
            <span className={`shrink-0 tabular-nums ${r.you ? "" : r.note.startsWith("+") ? "text-sea" : r.note.startsWith("\u2212") ? "text-[#ff9478]" : "text-bone/80"}`}>{r.note}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
