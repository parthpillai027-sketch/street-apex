"use client";
import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { Profile } from "@/lib/api-types";
import { useGame } from "@/game/store";
import { authDone } from "./actions";
import { Tabs } from "./primitives";

type Mode = "guest" | "login" | "register";
const COPY: Record<Mode, { url: string; submit: string; note: string }> = {
  guest: { url: "/api/auth/guest", submit: "Start driving", note: "No password needed. You can add one later to keep your name and times." },
  login: { url: "/api/auth/login", submit: "Log in", note: "Welcome back." },
  register: { url: "/api/auth/register", submit: "Create account", note: "At least 8 characters. Your laps and wins follow you to any browser." },
};

export function AuthDialog() {
  const profile = useGame((s) => s.profile);
  const [mode, setMode] = useState<Mode>(profile ? "register" : "guest");
  const [username, setUsername] = useState(profile?.username ?? "");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && authDone(null);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const p = await api<Profile>(COPY[mode].url, { method: "POST", body: mode === "guest" ? { username } : { username, password } });
      if (mode === "guest" && p.username !== username.trim()) useGame.getState().toast(`${username.trim()} was taken, so you're ${p.username}.`);
      authDone(p);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="pointer-events-auto absolute inset-0 z-40 grid place-items-center bg-ink/55 p-4" onPointerDown={(e) => e.target === e.currentTarget && authDone(null)}>
      <form role="dialog" aria-modal="true" aria-labelledby="auth-title" onSubmit={submit} className="glass rise w-full max-w-[400px] p-6">
        <div className="mb-4 flex items-start justify-between">
          <h2 id="auth-title" className="text-2xl font-bold [font-stretch:80%]">{profile ? "Keep this driver" : "Who's driving?"}</h2>
          <button type="button" className="-mr-2 -mt-1 grid size-10 place-items-center rounded-lg text-haze hover:text-bone" onClick={() => authDone(null)} aria-label="Close">
            <X size={20} />
          </button>
        </div>
        <Tabs
          label="Sign-in method"
          value={mode}
          onChange={(m) => {
            setMode(m);
            setError("");
          }}
          options={profile ? [{ id: "register", label: "Add password" }, { id: "login", label: "Switch account" }] : [{ id: "guest", label: "Guest" }, { id: "login", label: "Log in" }, { id: "register", label: "Sign up" }]}
        />
        <label className="mt-5 block text-sm font-medium text-haze">
          Driver name
          <input className="field mt-1.5 text-lg text-bone" autoFocus autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} maxLength={16} minLength={3} required spellCheck={false} />
        </label>
        {mode !== "guest" && (
          <label className="mt-4 block text-sm font-medium text-haze">
            Password
            <input className="field mt-1.5 text-lg text-bone" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} value={password} onChange={(e) => setPassword(e.target.value)} minLength={mode === "register" ? 8 : 1} required />
          </label>
        )}
        <p className={`mt-3 min-h-10 text-sm ${error ? "font-semibold text-[#ff9a86]" : "text-haze"}`} role={error ? "alert" : undefined}>{error || COPY[mode].note}</p>
        <button className="btn btn-primary mt-3 w-full" disabled={busy}>{busy ? "One moment…" : COPY[mode].submit}</button>
      </form>
    </div>
  );
}
