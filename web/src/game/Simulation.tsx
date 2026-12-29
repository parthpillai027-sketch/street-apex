"use client";
import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  CARS, NO_INPUT, PHYSICS_DT, RACE_LAPS, autopilot, collideWithCar, pushClear, resetToTrack, slipstreamFrom, stepCar, stepRivals, trackPoint, wrapAngle, type OtherCar,
} from "@apex/shared";
import { audio } from "./audio";
import { readInput } from "./input";
import { remotePose, sendState, serverNow } from "./net";
import { rt } from "./runtime";
import { showRivals, soloFrame, soloStep, startSolo } from "./solo";
import { field, useGame } from "./store";

/** Runs before everything else each frame: physics, lap timing, networking, sound. */
export function Simulation() {
  const screen = useGame((s) => s.screen);
  const runId = useGame((s) => s.runId);
  const acc = useRef(0);
  const beeped = useRef(4);

  useEffect(() => {
    if (screen === "solo") startSolo();
    else if (screen !== "race") rt.live = false;
    acc.current = 0;
    beeped.current = 4;
  }, [screen, runId]);

  useFrame(({ camera }, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    rt.fps += (1 / Math.max(rawDt, 0.001) - rt.fps) * 0.05;
    const g = useGame.getState();
    const racing = g.screen === "race";
    if (!rt.live || (!racing && g.screen !== "solo") || (g.paused && !racing)) {
      audio.frame(null, { forward: 0, throttle: 0, slip: 0, drifting: false, nitro: false, revving: false });
      return;
    }

    if (racing && g.room?.startAt) rt.clock = serverNow() - g.room.startAt;
    const raw = g.paused ? NO_INPUT : readInput();
    // Online, the others are where the network says; in solo they are simulated here, step by step
    let others: OtherCar[] = racing ? [] : rt.rivals.map((x) => x.car);
    if (racing) for (const slot of rt.remotes.keys()) {
      const v = remotePose(slot);
      if (v) others.push(v);
    }

    acc.current += dt;
    let n = 0;
    while (acc.current >= PHYSICS_DT) {
      acc.current -= PHYSICS_DT;
      n++;
      const c = rt.car;
      rt.prev.x = c.x;
      rt.prev.z = c.z;
      rt.prev.heading = c.heading;
      if (!racing) rt.clock += PHYSICS_DT * 1000;
      if (rt.clock < 0) continue;
      const input = rt.finished ? autopilot(c, rt.spec, { pace: 0.6 }) : raw;
      if (rt.finished) input.nitro = false;
      if (n % 6 === 1) c.slipstream += (slipstreamFrom(c, others) - c.slipstream) * 0.2;
      stepCar(c, input, rt.spec, PHYSICS_DT);
      for (const o of others) collideWithCar(c, o);
      if (!racing) {
        soloStep(rt.tracker.update(c.s, rt.clock));
        stepRivals(rt.rivals, c, rt.tracker.dist, rt.clock, PHYSICS_DT);
      }
    }

    const c = rt.car;
    const u = acc.current / PHYSICS_DT;
    rt.view.x = rt.prev.x + (c.x - rt.prev.x) * u;
    rt.view.z = rt.prev.z + (c.z - rt.prev.z) * u;
    rt.view.heading = rt.prev.heading + wrapAngle(c.heading - rt.prev.heading) * u;

    if (!racing) {
      showRivals(u);
      others = [...rt.remotes.values()].flatMap((x) => x.view ?? []);
    }
    for (const o of others) {
      const d = pushClear(rt.view, o);
      if (!d) continue;
      for (const b of [rt.view, c, rt.prev]) {
        b.x += d.x;
        b.z += d.z;
      }
    }

    if (racing) {
      if (rt.clock >= 0 && !rt.finished) {
        for (const e of rt.tracker.update(c.s, rt.clock)) {
          rt.events.push(e);
          if (e.type === "lap") {
            audio.chime(true);
            if (e.lap >= RACE_LAPS) rt.finished = true;
          }
        }
      }
      sendState();
    } else soloFrame();

    // Countdown: 3, 2, 1, go
    const tick = Math.ceil(-rt.clock / 1000);
    if (tick !== beeped.current && tick <= 3 && tick >= 0) {
      if (tick < beeped.current) audio.beep(tick === 0);
      beeped.current = tick;
    }
    if (tick > 3) beeped.current = 4;

    // Contact feedback
    if (c.impact > 1.5) {
      rt.hit = c.impact;
      rt.hitSide = c.impactSide;
      rt.shake = Math.min(1, rt.shake + c.impact * 0.035);
      if (c.impact > 3) audio.thud(c.impact);
    }
    c.impact = 0;
    rt.shake = Math.max(0, rt.shake - dt * 2.4);

    const road = trackPoint(c.s);
    const along = c.vx * road.tx + c.vz * road.tz;
    rt.wrongWay = along < -4 || (Math.cos(c.heading - road.heading) < -0.3 && rt.clock > 0) ? rt.wrongWay + dt : 0;

    audio.frame(rt.spec, { forward: c.forward, throttle: rt.finished ? 0.4 : raw.throttle, slip: c.slip, drifting: c.drifting, nitro: c.nitroOn, revving: rt.clock < 0 });
    let i = 0;
    for (const r of rt.remotes.values()) {
      const p = field(g).find((x) => x.slot === r.slot);
      if (!r.view || !p) {
        audio.remote(i++, null, 0, 0, 0, 0);
        continue;
      }
      const dx = r.view.x - camera.position.x;
      const dz = r.view.z - camera.position.z;
      const d = Math.max(1, Math.hypot(dx, dz));
      const e = camera.matrixWorld.elements;
      const closing = -((r.view.vx - c.vx) * dx + (r.view.vz - c.vz) * dz) / d;
      audio.remote(i++, CARS[p.carId], Math.hypot(r.view.vx, r.view.vz), d, (dx * e[0]! + dz * e[2]!) / d, closing);
    }
  }, -2);
  return null;
}

export function requestReset() {
  if (!rt.live || rt.finished || rt.clock < 0) return;
  resetToTrack(rt.car);
  rt.prev = { x: rt.car.x, z: rt.car.z, heading: rt.car.heading };
}
