"use client";
import dynamic from "next/dynamic";
import { useEffect } from "react";
import { api } from "@/lib/api";
import { SOLO_SITE } from "@/lib/site";
import type { Profile } from "@/lib/api-types";
import { audio } from "@/game/audio";
import { bindKeyboard, clearInput } from "@/game/input";
import { joinRoom } from "@/game/net";
import { requestReset } from "@/game/Simulation";
import { loadPrefs, useGame } from "@/game/store";
import { adoptProfile, go, withProfile } from "./actions";
import { AuthDialog } from "./AuthDialog";
import { Controls } from "./Controls";
import { Garage } from "./Garage";
import { Hud } from "./Hud";
import { Leaderboard } from "./Leaderboard";
import { MainMenu } from "./MainMenu";
import { Multiplayer } from "./Multiplayer";
import { Loading, PauseMenu, PodiumPanel, Reconnecting, SoloResults, Toasts } from "./Overlays";
import { TopBar } from "./TopBar";

const GameCanvas = dynamic(() => import("@/game/GameCanvas"), { ssr: false });
const isDriving = () => ["solo", "race"].includes(useGame.getState().screen);

export function GameApp() {
  const screen = useGame((s) => s.screen);
  const paused = useGame((s) => s.paused);
  const authOpen = useGame((s) => s.authOpen);
  const muted = useGame((s) => s.muted);
  const driving = screen === "solo" || screen === "race";

  useEffect(() => loadPrefs(), []);
  useEffect(() => audio.setMuted(muted), [muted]);
  useEffect(() => clearInput(), [paused, screen]);

  useEffect(() => {
    if (SOLO_SITE) return;
    // Shared invite links (?room=K7PX) go straight to the lobby once we know who is driving.
    const invite = () => {
      const code = new URLSearchParams(location.search).get("room")?.toUpperCase();
      if (!code) return;
      withProfile(() => {
        go("multiplayer");
        joinRoom(code).catch((e: Error) => useGame.getState().toast(e.message, "bad"));
      });
    };
    const g = useGame.getState();
    api<{ user: Profile | null }>("/api/auth/me").then(
      ({ user }) => {
        if (user) adoptProfile(user);
        g.set({ profileLoaded: true });
        invite();
      },
      (e: Error) => {
        g.set({ profileLoaded: true });
        g.toast(e.message, "bad");
      },
    );
  }, []);

  useEffect(() => {
    const unlock = () => audio.unlock();
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    const hidden = () => {
      const g = useGame.getState();
      if (document.hidden && g.screen === "solo") g.set({ paused: true });
    };
    document.addEventListener("visibilitychange", hidden);
    const unbind = bindKeyboard(
      () => isDriving() && !useGame.getState().paused,
      (code) => {
        const g = useGame.getState();
        if (code === "KeyM") g.set({ muted: !g.muted });
        if (!isDriving() || g.authOpen) return;
        if (g.soloResult && g.screen === "solo") return;
        if (code === "Escape" || code === "KeyP") g.set({ paused: !g.paused });
        else if (g.paused) return;
        else if (code === "KeyC") g.set({ camera: g.camera === "chase" ? "cockpit" : "chase" });
        else if (code === "KeyR") requestReset();
      },
    );
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      document.removeEventListener("visibilitychange", hidden);
      unbind();
    };
  }, []);

  return (
    <main className="fixed inset-0 overflow-hidden">
      <GameCanvas />
      {/* Buttons opt back in to pointer events; everything else falls through to the 3D scene. */}
      <div className="pointer-events-none absolute inset-0">
        {screen === "menu" && <MainMenu />}
        {screen === "garage" && <Garage />}
        {screen === "leaderboard" && <Leaderboard />}
        {screen === "controls" && <Controls />}
        {screen === "multiplayer" && <Multiplayer />}
        {driving && <Hud />}
        {screen === "solo" && !paused && <SoloResults />}
        {driving && paused && <PauseMenu />}
        {screen === "podium" && <PodiumPanel />}
        {!driving && <TopBar />}
        <Reconnecting />
        {authOpen && <AuthDialog />}
        <Toasts />
        <Loading />
      </div>
    </main>
  );
}
