"use client";
import { useEffect, useState } from "react";
import { CARS, CAR_LIST, formatLap, type CarId } from "@apex/shared";
import { api } from "@/lib/api";
import type { LapRow, WinRow } from "@/lib/api-types";
import { go } from "./actions";
import { Panel, Swatch, Tabs } from "./primitives";

type Tab = "laps" | "wins";
type State = { key: string; laps?: LapRow[]; wins?: WinRow[]; error?: string };

function Name({ r }: { r: { username: string; house: boolean; you: boolean } }) {
  return (
    <>
      <span className={`truncate ${r.you ? "text-taxi" : ""}`}>{r.username}</span>
      {r.you && <span className="ml-1.5 text-sm font-medium text-taxi">you</span>}
      {r.house && <span className="ml-1.5 text-sm font-medium text-haze" title="Seeded driver, here to chase">House</span>}
    </>
  );
}

export function Leaderboard() {
  const [tab, setTab] = useState<Tab>("laps");
  const [car, setCar] = useState<CarId | "all">("all");
  const [tries, setTries] = useState(0);
  const [data, setData] = useState<State>({ key: "" });
  const key = `${tab}-${tab === "laps" ? car : ""}-${tries}`;

  useEffect(() => {
    let live = true;
    const url = `/api/leaderboard?type=${tab}${tab === "laps" && car !== "all" ? `&car=${car}` : ""}`;
    api<{ rows: LapRow[] & WinRow[] }>(url).then(
      (r) => live && setData({ key, [tab]: r.rows }),
      (e: Error) => live && setData({ key, error: e.message }),
    );
    return () => {
      live = false;
    };
  }, [key, tab, car]);

  const loading = data.key !== key;
  const rows = tab === "laps" ? data.laps : data.wins;
  return (
    <Panel title="Leaderboard" wide onBack={() => go("menu")}>
      <Tabs label="Leaderboard" value={tab} onChange={setTab} options={[{ id: "laps", label: "Lap times" }, { id: "wins", label: "Multiplayer wins" }]} />
      {tab === "laps" && (
        <div className="mt-3 flex shrink-0 flex-wrap gap-1.5" role="radiogroup" aria-label="Filter by car">
          {[{ id: "all" as const, name: "All cars" }, ...CAR_LIST].map((c) => (
            <button key={c.id} role="radio" aria-checked={car === c.id} onClick={() => setCar(c.id)} className={`min-h-8 rounded-lg border px-2.5 text-sm font-semibold [font-stretch:85%] ${car === c.id ? "border-taxi text-taxi" : "border-white/12 text-haze hover:text-bone"}`}>
              {c.name}
            </button>
          ))}
        </div>
      )}
      <div className="mt-3 min-h-0 flex-1 overflow-y-auto pr-1" aria-busy={loading}>
        {loading ? (
          <div className="space-y-2" aria-label="Loading">{Array.from({ length: 7 }, (_, i) => <div key={i} className="h-11 animate-pulse rounded-lg bg-white/6" />)}</div>
        ) : data.error ? (
          <div className="grid place-items-center gap-3 py-12 text-center">
            <p>{data.error}</p>
            <button className="btn btn-glass" onClick={() => setTries(tries + 1)}>Try again</button>
          </div>
        ) : !rows?.length ? (
          <p className="py-12 text-center text-haze">{tab === "laps" ? "No laps in this car yet. Set the first one." : "No races finished yet."}</p>
        ) : (
          <table className="num w-full text-[0.95rem]">
            <thead className="sticky top-0 bg-smoke/90 text-left text-sm text-haze">
              <tr>
                <th className="w-9 py-2 font-medium">#</th>
                <th className="w-[46%] font-medium">Driver</th>
                {tab === "laps" ? (
                  <>
                    <th className="hidden font-medium sm:table-cell">Sectors</th>
                    <th className="text-right font-medium">Lap</th>
                  </>
                ) : (
                  <>
                    <th className="text-right font-medium">Races</th>
                    <th className="text-right font-medium">Podiums</th>
                    <th className="text-right font-medium">Wins</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.username} className={`border-t border-white/8 ${r.you ? "bg-taxi/8" : ""}`}>
                  <td className="py-2.5 font-semibold text-haze">{r.rank}</td>
                  <td className="max-w-0 pr-3 font-semibold">
                    <span className="flex items-center"><Swatch carId={r.carId} livery={0} /><span className="w-2 shrink-0" /><Name r={r} /></span>
                    <span className="sr-only">{CARS[r.carId].name}</span>
                  </td>
                  {"lapMs" in r ? (
                    <>
                      <td className="hidden text-sm text-haze sm:table-cell">{r.sectors.map((s) => (s / 1000).toFixed(2)).join("  ")}</td>
                      <td className="text-right font-bold">{formatLap(r.lapMs)}</td>
                    </>
                  ) : (
                    <>
                      <td className="text-right">{r.races}</td>
                      <td className="text-right">{r.podiums}</td>
                      <td className="text-right font-bold">{r.wins}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </Panel>
  );
}
