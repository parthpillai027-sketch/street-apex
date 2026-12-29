"use client";
import { Suspense, useEffect, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Bloom, EffectComposer, HueSaturation, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import * as THREE from "three";
import { useAtmosphere } from "./atmosphere";
import { CameraRig } from "./CameraRig";
import { GhostCar, PlayerCar, Podium, RemoteCars, ShowcaseCar } from "./Cars";
import { Effects, clearEffects } from "./Effects";
import { Simulation } from "./Simulation";
import { autopilot, createCar, trackPoint } from "@apex/shared";
import { rt } from "./runtime";
import { useGame, type Quality } from "./store";
import { City, Land } from "./world/City";
import { Cones, Gantry, Lamps, Metro, Mist, Neon, Palms, Street } from "./world/Props";
import { Crowd } from "./world/Crowd";
import { Road } from "./world/Road";
import { Sea } from "./world/Sea";
import { Sky } from "./world/Sky";

const DPR: Record<Quality, [number, number]> = { low: [0.75, 1], medium: [1, 1.25], high: [1, 1.75] };

export default function GameCanvas() {
  const quality = useGame((s) => s.quality);
  return (
    <Canvas
      className="!fixed inset-0"
      dpr={DPR[quality]}
      shadows="percentage"
      gl={{ antialias: true, powerPreference: "high-performance", toneMapping: THREE.NeutralToneMapping }}
      camera={{ fov: 50, near: 0.1, far: 3200, position: [0, 2, 0] }}
    >
      <Suspense fallback={null}>
        <Simulation />
        <CameraRig />
        <World />
        <Actors />
        <Post />
        <Watchdog />
      </Suspense>
    </Canvas>
  );
}

function World() {
  const quality = useGame((s) => s.quality);
  return (
    <>
      <Sky />
      <Sea />
      <Land />
      <Road />
      <City />
      <Lamps />
      <Palms />
      <Crowd />
      <Cones />
      <Metro />
      <Neon />
      <Gantry />
      <Street />
      {quality !== "low" && <Mist />}
    </>
  );
}

function Actors() {
  const screen = useGame((s) => s.screen);
  const runId = useGame((s) => s.runId);
  const driving = screen === "solo" || screen === "race";
  useEffect(() => clearEffects(), [screen, runId]);
  return (
    <>
      {driving && <PlayerCar />}
      {screen === "race" && <RemoteCars />}
      {screen === "solo" && <GhostKeyed />}
      {screen === "podium" && <Podium />}
      {!driving && screen !== "podium" && <ShowcaseCar />}
      <Effects />
    </>
  );
}
/** Remounts when a new best lap changes the ghost's car. */
function GhostKeyed() {
  const laps = useGame((s) => s.soloLaps.length);
  return <GhostCar key={`${laps}-${rt.ghost?.carId}-${rt.ghost?.livery}`} />;
}

function Post() {
  const quality = useGame((s) => s.quality);
  const { colour = 1 } = useAtmosphere();
  if (quality === "low") return null;
  return (
    <EffectComposer key={`${quality}${colour}`} multisampling={quality === "high" ? 4 : 0} stencilBuffer={false}>
      <Bloom mipmapBlur intensity={0.62} luminanceThreshold={0.95} luminanceSmoothing={0.25} radius={0.72} />
      <Vignette offset={0.24} darkness={0.58} />
      <ToneMapping mode={ToneMappingMode.NEUTRAL} />
      {colour < 1 ? <HueSaturation saturation={colour - 1} /> : <></>}
    </EffectComposer>
  );
}

/** Dev only: drop the car anywhere on the lap at speed. */
function teleport(r: typeof rt, s: number, lateral: number, speed: number) {
  const p = trackPoint(s, lateral);
  Object.assign(r.car, createCar(p.x, p.z, p.heading), { vx: p.tx * speed, vz: p.tz * speed, forward: speed });
  r.tracker.resume(s, r.clock);
}

/** Marks the world ready after its first real frames, then steps quality down if the machine struggles. */
function Watchdog() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const n = useRef(0);
  const slow = useRef(0);
  const busy = useRef(true);
  useEffect(() => {
    const m = THREE.DefaultLoadingManager;
    m.onStart = () => void (busy.current = true);
    m.onLoad = () => void (busy.current = false);
  }, []);
  useEffect(() => {
    // Handles for the browser smoke tests and for poking at the game from the console.
    if (process.env.NODE_ENV !== "production") Object.assign(window, { __apex: { rt, game: useGame, gl, scene, camera }, __place: teleport, __autopilot: autopilot });
  }, [gl, scene, camera]);
  useFrame((_, dt) => {
    n.current++;
    const g = useGame.getState();
    // Hold the loading screen until the sky and surfaces are in; a missing file still counts as finished.
    if (!g.ready) {
      if (!busy.current && scene.environment) g.set({ ready: true });
      else if (n.current > 2) n.current = 2;
    }
    if (!g.autoQuality || n.current < 60 || document.hidden || dt > 0.5) return;
    slow.current = rt.fps < 45 ? slow.current + dt : Math.max(0, slow.current - dt * 2);
    if (slow.current > 2.5) {
      const next = g.quality === "high" ? "medium" : g.quality === "medium" ? "low" : null;
      slow.current = 0;
      n.current = 0;
      if (next) g.set({ quality: next });
    }
  });
  return null;
}
