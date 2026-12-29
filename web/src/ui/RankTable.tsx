"use client";
import { useEffect, useRef, useState } from "react";
import { CARS, TRACK_LENGTH, formatLap, paceMs, splitAt } from "@apex/shared";
import { rt } from "@/game/runtime";
import { useGame } from "@/game/store";
import { api } from "@/lib/api";
import type { LapRow } from "@/lib/api-types";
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
/** The first moments of a lap say nothing about it, so the saved order stays up until then. */
const SETTLE_MS = 2500;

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

function raceTable(): Table {
  const { room, playerId } = useGame.getState();
  const cars = (room?.players ?? []).flatMap((p) => {
    const you = p.id === playerId;
    const info = rt.remotes.get(p.slot)?.info;
    if (!you && !info) return [];
    return [{ p, you, place: you ? rt.position : info!.position, dist: you ? rt.tracker.dist : info!.dist, done: you ? rt.finished : info!.finished }];
  }).sort((a, b) => a.place - b.place || Number(b.you) - Number(a.you));
  const mine = paceMs(rt.tracker.dist);
  const rows = cars.map((c, i): Row => {
    const d = mine - paceMs(c.dist);
    // The server settles the order; keep the sign in step with it between snapshots.
    const signed = c.place < rt.position ? Math.min(d, 0) : Math.max(d, 0);
    return {
      id: c.p.id, rank: i + 1, name: c.p.name, you: c.you, dim: !c.p.connected, color: CARS[c.p.carId].liveries[c.p.livery]!.glow,
      note: c.done ? "Finished" : c.you ? "" : rt.clock < 0 || rt.finished ? "" : gap(signed, 1),
    };
  });
  return { title: "Race", rank: rows.find((r) => r.you)?.rank ?? null, total: String(room?.players.length ?? 1), rows };
}

function soloTable(rivals: LapRow[]): Table {
  const { profile, soloLaps, carId, livery } = useGame.getState();
  const best = Math.min(profile?.bestLapMs ?? Infinity, ...soloLaps.map((l) => l.lapMs));
  const now = rt.tracker.currentLapMs(rt.clock);
  const live = rt.tracker.timing && now > SETTLE_MS;
  const dist = rt.tracker.dist - Math.floor(rt.tracker.dist / TRACK_LENGTH) * TRACK_LENGTH;
  const you = { id: "you", name: profile?.username ?? "You", you: true, color: CARS[carId].liveries[livery]!.glow, ms: live ? now : best };
  const all = [
    ...rivals.map((r) => ({ id: r.username, name: r.username, you: false, color: CARS[r.carId].liveries[0]!.glow, ms: live ? splitAt(r.sectors, dist) : r.lapMs })),
    you,
  ].sort((a, b) => a.ms - b.ms);
  const rows = all.map((r, i): Row => ({
    id: r.id, rank: i + 1, name: r.name, you: r.you, color: r.color,
    note: live ? (r.you ? "" : gap(r.ms - now, 2)) : Number.isFinite(r.ms) ? formatLap(r.ms) : "No time",
  }));
  return { title: live ? "This lap" : "Best laps", rank: rows.findIndex((r) => r.you) + 1, total: String(rows.length), rows };
}

/** Live running order: the race in multiplayer, this lap against the leaderboard in solo. */
export function RankTable({ race }: { race: boolean }) {
  const runId = useGame((s) => s.runId);
  const [rivals, setRivals] = useState<LapRow[] | null>(null);
  const [table, setTable] = useState<Table | null>(null);
  const last = useRef(0);
  const shown = useRef("");

  useEffect(() => {
    // Builds the pace curve during the countdown rather than mid-corner.
    paceMs(0);
    if (race) return;
    let on = true;
    api<{ rows: LapRow[] }>("/api/leaderboard?type=laps").then((r) => on && setRivals(r.rows.filter((x) => !x.you)), () => {});
    return () => void (on = false);
  }, [race, runId]);

  useRaf(() => {
    const t = performance.now();
    if (t - last.current < REFRESH_MS || (!race && !rivals)) return;
    last.current = t;
    const full = race ? raceTable() : soloTable(rivals!);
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
