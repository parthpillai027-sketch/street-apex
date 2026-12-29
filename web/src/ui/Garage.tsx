"use client";
import { CARS, CAR_LIST, kmh, type CarId } from "@apex/shared";
import { useGame } from "@/game/store";
import { chooseCar, go, playSolo } from "./actions";
import { Panel, Swatch } from "./primitives";

function Bar({ label, value, note, color }: { label: string; value: number; note: string; color: string }) {
  return (
    <div className="grid grid-cols-[84px_1fr_78px] items-center gap-3 text-sm">
      <span className="font-medium text-haze">{label}</span>
      <span className="h-2 overflow-hidden rounded-full bg-black/40" role="meter" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}>
        <span className="block h-full rounded-full transition-[width] duration-500 ease-out" style={{ width: `${value}%`, background: color }} />
      </span>
      <span className="num text-right font-semibold [font-stretch:85%]">{note}</span>
    </div>
  );
}

export function CarList({ compact = false }: { compact?: boolean }) {
  const carId = useGame((s) => s.carId);
  const livery = useGame((s) => s.livery);
  const liveries = useGame((s) => s.profile?.liveries);
  return (
    <div role="radiogroup" aria-label="Car" className="grid shrink-0 grid-cols-2 gap-2">
      {CAR_LIST.map((c) => {
        const on = c.id === carId;
        return (
          <button
            key={c.id}
            role="radio"
            aria-checked={on}
            onClick={() => chooseCar(c.id)}
            className={`rounded-xl border px-3 text-left transition-colors ${compact ? "py-2" : "py-2.5"} ${on ? "border-taxi bg-taxi/12" : "border-white/12 bg-white/5 hover:bg-white/10"}`}
          >
            <span className="flex items-center gap-2 font-bold [font-stretch:85%]">
              <Swatch carId={c.id} livery={on ? livery : (liveries?.[c.id] ?? 0)} /> {c.name}
            </span>
            {!compact && <span className="text-sm text-haze">{c.tagline}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function LiveryPicker({ carId }: { carId: CarId }) {
  const livery = useGame((s) => s.livery);
  const spec = CARS[carId];
  return (
    <div>
      <div role="radiogroup" aria-label="Livery" className="flex gap-2">
        {spec.liveries.map((l, i) => (
          <button
            key={l.name}
            role="radio"
            aria-checked={livery === i}
            aria-label={l.name}
            title={l.name}
            onClick={() => chooseCar(carId, i)}
            className={`h-11 flex-1 rounded-xl border-2 transition-transform hover:scale-[1.03] ${livery === i ? "border-bone" : "border-transparent"}`}
            style={{ background: `linear-gradient(115deg, ${l.body} 62%, ${l.accent} 62% 86%, ${l.glow} 86%)` }}
          />
        ))}
      </div>
      <p className="mt-1.5 text-sm text-haze">{spec.liveries[livery]?.name}</p>
    </div>
  );
}

export function Garage() {
  const carId = useGame((s) => s.carId);
  const c = CARS[carId];
  const glow = c.liveries[0].glow;
  return (
    <Panel title="Garage" onBack={() => go("menu")}>
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto pr-1">
        <CarList />
        <p className="text-[0.95rem] leading-snug text-bone/90">{c.blurb}</p>
        <div className="space-y-2.5">
          <Bar label="Top speed" value={c.stats.speed} note={`${Math.round(kmh(c.topSpeed))} km/h`} color={glow} />
          <Bar label="Acceleration" value={c.stats.accel} note={`${(c.accel / 9.81).toFixed(1)} g`} color={glow} />
          <Bar label="Handling" value={c.stats.handling} note={`${(c.grip / 9.81).toFixed(1)} g`} color={glow} />
          <Bar label="Nitro" value={c.stats.nitro} note={`${c.nitroSeconds.toFixed(1)} s`} color={glow} />
        </div>
        <LiveryPicker carId={carId} />
      </div>
      <button className="btn btn-primary mt-4 w-full shrink-0" onClick={playSolo}>Drive the {c.name}</button>
    </Panel>
  );
}
