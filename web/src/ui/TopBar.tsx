"use client";
import { CloudMoon, LogOut, Moon, Settings2, Sun, Sunset, UserRound, Volume2, VolumeX } from "lucide-react";
import { useState } from "react";
import { formatLap, TIMES_OF_DAY, type TimeOfDay } from "@apex/shared";
import { api } from "@/lib/api";
import { audio } from "@/game/audio";
import { ATMOSPHERES } from "@/game/atmosphere";
import { sendTime } from "@/game/net";
import { useGame, type Quality } from "@/game/store";
import { adoptProfile } from "./actions";

const ICON: Record<TimeOfDay, typeof Sun> = { golden: Sun, dusk: Sunset, midnight: Moon, overcast: CloudMoon };

export function TimeOfDayPicker({ labels = false }: { labels?: boolean }) {
  const tod = useGame((s) => s.timeOfDay);
  const room = useGame((s) => s.room);
  const me = useGame((s) => s.playerId);
  const locked = !!room && !room.players.find((p) => p.id === me)?.isHost;
  const pick = (t: TimeOfDay) => {
    audio.click();
    if (room) sendTime(t);
    else useGame.getState().set({ timeOfDay: t });
  };
  return (
    <div role="radiogroup" aria-label="Time of day" className={`gap-1 rounded-xl bg-black/30 p-1 ${labels ? "grid w-full grid-cols-2" : "flex"}`}>
      {TIMES_OF_DAY.map((t) => {
        const I = ICON[t];
        return (
          <button
            key={t}
            role="radio"
            aria-checked={tod === t}
            aria-label={ATMOSPHERES[t].label}
            title={ATMOSPHERES[t].label}
            disabled={locked}
            onClick={() => pick(t)}
            className={`flex min-h-9 items-center justify-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold transition-colors ${labels ? "flex-1" : ""} ${tod === t ? "bg-bone text-ink" : "text-haze enabled:hover:text-bone disabled:opacity-40"}`}
          >
            <I size={17} />
            {labels && <span className="whitespace-nowrap [font-stretch:80%]">{ATMOSPHERES[t].label}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function SoundButton() {
  const muted = useGame((s) => s.muted);
  return (
    <button className="btn btn-glass backdrop-blur-md !min-h-11 !px-3" aria-pressed={muted} aria-label={muted ? "Turn sound on" : "Mute sound"} onClick={() => useGame.getState().set({ muted: !muted })}>
      {muted ? <VolumeX size={19} /> : <Volume2 size={19} />}
    </button>
  );
}

export function QualityPicker() {
  const quality = useGame((s) => s.quality);
  const auto = useGame((s) => s.autoQuality);
  const opts: ("auto" | Quality)[] = ["auto", "low", "medium", "high"];
  const value = auto ? "auto" : quality;
  return (
    <div role="radiogroup" aria-label="Graphics quality" className="flex gap-1 rounded-xl bg-black/30 p-1">
      {opts.map((o) => (
        <button
          key={o}
          role="radio"
          aria-checked={value === o}
          onClick={() => useGame.getState().set(o === "auto" ? { autoQuality: true, quality: "high" } : { autoQuality: false, quality: o })}
          className={`min-h-9 flex-1 rounded-lg px-2.5 text-sm font-semibold capitalize transition-colors ${value === o ? "bg-bone text-ink" : "text-haze hover:text-bone"}`}
        >
          {o}
        </button>
      ))}
    </div>
  );
}

export function TopBar() {
  const profile = useGame((s) => s.profile);
  const loaded = useGame((s) => s.profileLoaded);
  const room = useGame((s) => s.room);
  const [open, setOpen] = useState(false);
  const logout = async () => {
    setOpen(false);
    await api("/api/auth/logout", { method: "POST" }).catch(() => {});
    adoptProfile(null);
  };
  return (
    <div className="pointer-events-auto absolute right-3 top-3 z-20 flex items-center gap-2 md:right-8 md:top-7 short:top-3">
      <SoundButton />
      <div className="relative">
        <button className="btn btn-glass backdrop-blur-md !min-h-11 !px-3" aria-expanded={open} aria-label="Settings" onClick={() => setOpen(!open)}>
          <Settings2 size={19} />
        </button>
        {open && (
          <>
            <button className="fixed inset-0 cursor-default" aria-label="Close settings" onClick={() => setOpen(false)} />
            <div className="glass rise absolute right-0 top-13 w-[310px] max-w-[88vw] space-y-4 p-4">
              <div>
                <p className="mb-1.5 text-sm font-medium text-haze">Time of day</p>
                <TimeOfDayPicker labels />
              </div>
              <div>
                <p className="mb-1.5 text-sm font-medium text-haze">Graphics</p>
                <QualityPicker />
              </div>
              {profile && (
                <div className="border-t border-white/10 pt-3">
                  <dl className="num grid grid-cols-3 gap-2 text-sm">
                    <div><dt className="text-haze">Best lap</dt><dd className="font-semibold">{formatLap(profile.bestLapMs)}</dd></div>
                    <div><dt className="text-haze">Wins</dt><dd className="font-semibold">{profile.wins}</dd></div>
                    <div><dt className="text-haze">Races</dt><dd className="font-semibold">{profile.races}</dd></div>
                  </dl>
                  {!room && (
                    <button className="mt-3 flex min-h-9 items-center gap-2 text-sm font-semibold text-haze hover:text-bone" onClick={logout}>
                      <LogOut size={16} /> {profile.isGuest ? "Drop this guest name" : "Log out"}
                    </button>
                  )}
                </div>
              )}
            </div>
          </>
        )}
      </div>
      {loaded && (
        <button className="btn btn-glass backdrop-blur-md !min-h-11 max-w-[190px] !px-3.5" disabled={!!room || (!!profile && !profile.isGuest)} style={{ opacity: 1 }} onClick={() => useGame.getState().set({ authOpen: true })}>
          <UserRound size={18} className="shrink-0" />
          <span className="truncate">{profile ? profile.username : "Sign in"}</span>
          {profile?.isGuest && <span className="hidden text-sm font-medium text-taxi sm:inline">Save</span>}
        </button>
      )}
    </div>
  );
}
