"use client";
import { Check, Copy, Crown, Globe, Lock, WifiOff, Zap } from "lucide-react";
import { useEffect, useState } from "react";
import { CARS, MAX_PLAYERS, MIN_PLAYERS, ROOM_CODE_LENGTH, type RoomSnapshot } from "@apex/shared";
import { createRoom, joinRoom, leaveRoom, quickMatch, sendReady, startRace } from "@/game/net";
import { useGame } from "@/game/store";
import { exitToMenu } from "./actions";
import { CarList, LiveryPicker } from "./Garage";
import { Panel, Swatch } from "./primitives";
import { TimeOfDayPicker } from "./TopBar";

export function Multiplayer() {
  const room = useGame((s) => s.room);
  return room ? <Lobby room={room} /> : <FindRace />;
}

function FindRace() {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const run = async (what: string, fn: () => Promise<void>) => {
    setBusy(what);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(null);
  };
  return (
    <Panel title="Multiplayer" onBack={exitToMenu}>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1">
        <p className="text-haze">Three laps, up to {MAX_PLAYERS} drivers.</p>
        <button className="btn btn-primary shrink-0" disabled={!!busy} onClick={() => run("quick", quickMatch)}>
          <Zap size={18} /> {busy === "quick" ? "Finding a race…" : "Quick match"}
        </button>
        <div className="grid shrink-0 grid-cols-2 gap-2.5">
          <button className="btn btn-glass" disabled={!!busy} onClick={() => run("private", () => createRoom(false))}><Lock size={17} /> Private room</button>
          <button className="btn btn-glass" disabled={!!busy} onClick={() => run("public", () => createRoom(true))}><Globe size={17} /> Public room</button>
        </div>
        <form
          className="mt-3 shrink-0"
          onSubmit={(e) => {
            e.preventDefault();
            void run("join", () => joinRoom(code));
          }}
        >
          <label className="text-sm font-medium text-haze" htmlFor="code">Have a room code?</label>
          <div className="mt-1.5 flex gap-2.5">
            <input id="code" className="field num text-center !text-2xl !font-bold uppercase tracking-[0.3em] text-bone" value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} maxLength={ROOM_CODE_LENGTH} placeholder="K7PX" autoComplete="off" spellCheck={false} />
            <button className="btn btn-glass shrink-0" disabled={!!busy || code.length !== ROOM_CODE_LENGTH}>Join</button>
          </div>
        </form>
        <p role="alert" className="min-h-6 text-sm font-semibold text-[#ff9a86]">{error}</p>
      </div>
    </Panel>
  );
}

function Lobby({ room }: { room: RoomSnapshot }) {
  const me = room.players.find((p) => p.id === useGame.getState().playerId);
  const carId = useGame((s) => s.carId);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const others = room.players.filter((p) => !p.isHost);
  const waiting = others.filter((p) => !p.ready).length;
  const enough = room.players.length >= MIN_PLAYERS;

  useEffect(() => {
    // Refreshing or sharing the address bar lands back in this room.
    history.replaceState(null, "", `?room=${room.code}`);
    return () => history.replaceState(null, "", location.pathname);
  }, [room.code]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${location.origin}/?room=${room.code}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("Couldn't copy. Read the code out instead.");
    }
  };

  return (
    <Panel title="Lobby" onBack={() => { leaveRoom(); }}>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1">
        <button onClick={copy} className="group flex shrink-0 items-center justify-between rounded-xl bg-black/35 px-4 py-3 text-left" aria-label={`Room code ${room.code}. Copy invite link`}>
          <span className="num text-4xl font-extrabold tracking-[0.18em] text-taxi">{room.code}</span>
          <span className="flex items-center gap-1.5 text-sm font-semibold text-haze group-hover:text-bone">{copied ? <Check size={16} /> : <Copy size={16} />}{copied ? "Copied" : "Copy invite"}</span>
        </button>

        <ul className="shrink-0 space-y-1.5" aria-label="Drivers">
          {Array.from({ length: MAX_PLAYERS }, (_, i) => {
            const p = room.players[i];
            if (!p) return <li key={i} className="flex h-11 items-center rounded-xl border border-dashed border-white/14 px-3 text-sm text-haze/80">Open slot</li>;
            return (
              <li key={p.id} className="flex h-11 items-center gap-2.5 rounded-xl bg-white/7 px-3">
                <Swatch carId={p.carId} livery={p.livery} size={18} />
                <span className="min-w-0 flex-1 leading-tight">
                  <span className={`block truncate font-semibold ${p.id === me?.id ? "text-taxi" : ""}`}>{p.name}</span>
                  <span className="block truncate text-sm text-haze">{CARS[p.carId].name}</span>
                </span>
                {!p.connected ? <WifiOff size={17} className="text-ember" aria-label="Disconnected" />
                  : p.isHost ? <span className="flex items-center gap-1 text-sm font-semibold text-taxi"><Crown size={16} /> Host</span>
                  : <span className={`text-sm font-semibold ${p.ready ? "text-sea" : "text-haze"}`}>{p.ready ? "Ready" : "Choosing"}</span>}
              </li>
            );
          })}
        </ul>

        <CarList compact />
        <LiveryPicker carId={carId} />
        <TimeOfDayPicker labels />
      </div>
      <div className="shrink-0 pt-4">
          {me?.isHost ? (
            <button className="btn btn-primary w-full" disabled={!enough || waiting > 0} onClick={() => startRace().catch((e: Error) => setError(e.message))}>
              {!enough ? "Waiting for another driver" : waiting ? `Waiting for ${waiting} to ready up` : "Start race"}
            </button>
          ) : (
            <button className={`btn w-full ${me?.ready ? "btn-glass" : "btn-primary"}`} onClick={() => sendReady(!me?.ready)}>
              {me?.ready ? "Not ready" : "Ready"}
            </button>
          )}
          {error && <p role="alert" className="mt-2 text-sm font-semibold text-[#ff9a86]">{error}</p>}
      </div>
    </Panel>
  );
}
