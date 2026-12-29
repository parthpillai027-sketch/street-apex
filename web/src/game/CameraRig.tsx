"use client";
import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { EYE } from "./Cockpit";
import { SHOWCASE, rt } from "./runtime";
import { useGame } from "./store";

/** Drag offset for the showcase turntable, radians. */
export const turntable = { yaw: 2.9, spin: 0.22, dragging: false };

const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt));

const UP = new THREE.Vector3(0, 1, 0);
const tmp = new THREE.Vector3();
const quat = new THREE.Quaternion();
const chassis = new THREE.Euler();
const nod = new THREE.Euler();

export function CameraRig() {
  const { camera, size, gl } = useThree();
  const cam = camera as unknown as THREE.PerspectiveCamera;
  const st = useRef({ dir: 0, pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 50, ox: 0, oy: 0, mode: "", t: 0, v: 0, gx: 0, gz: 0, eyes: 0 });

  useEffect(() => {
    camera.layers.enable(1);
    camera.rotation.order = "YXZ";
  }, [camera]);

  useEffect(() => {
    const el = gl.domElement;
    let last = 0;
    const down = (e: PointerEvent) => {
      const s = useGame.getState().screen;
      if (s !== "garage" && s !== "menu") return;
      turntable.dragging = true;
      last = e.clientX;
    };
    const move = (e: PointerEvent) => {
      if (!turntable.dragging) return;
      turntable.yaw += (e.clientX - last) * 0.008;
      last = e.clientX;
    };
    const up = () => (turntable.dragging = false);
    el.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => {
      el.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  }, [gl]);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const s = st.current;
    s.t += dt;
    const g = useGame.getState();
    const driving = rt.live && (g.screen === "solo" || g.screen === "race");
    const mode = driving ? g.camera : g.screen === "podium" ? "podium" : "show";
    const cut = mode !== s.mode || (driving && Math.hypot(s.pos.x - rt.view.x, s.pos.z - rt.view.z) > 60);
    s.mode = mode;
    const aspect = size.width / size.height;
    const portrait = aspect < 0.9;
    let fov = 50;
    let ox = 0;
    let oy = 0;

    const ride = rt.ride;
    if (driving) {
      const c = rt.car;
      const v = rt.view;
      const speed = Math.min(1.15, Math.abs(c.forward) / 95);
      // Look between where the nose points and where the car is going, so slides read as slides.
      let face = v.heading;
      if (c.forward > 8) {
        const slipAngle = Math.atan2(c.slip, c.forward);
        face += slipAngle * 0.62;
      }
      let dd = face - s.dir;
      dd = Math.atan2(Math.sin(dd), Math.cos(dd));
      s.dir = cut ? face : s.dir + dd * (1 - Math.exp(-9 * dt));
      const buzz = rt.shake * 0.35 + (c.nitroOn ? 0.028 : 0) + speed ** 3 * 0.012 + (c.offroad && speed > 0.2 ? 0.03 : 0);
      const jx = (Math.sin(s.t * 71) + Math.sin(s.t * 113.3)) * 0.5 * buzz;
      const jy = (Math.sin(s.t * 83.7) + Math.sin(s.t * 129.1)) * 0.5 * buzz;

      if (mode === "chase") {
        const back = 6.1 + speed * 0.9 + (c.nitroOn ? 0.8 : 0) + (portrait ? 1.4 : 0);
        const sin = Math.sin(s.dir);
        const cos = Math.cos(s.dir);
        s.pos.set(v.x - sin * back + cos * jx, 2.25 + speed * 0.1 + jy + (ride?.heave ?? 0) * 0.5, v.z - cos * back - sin * jx);
        s.look.set(v.x + sin * 9, 0.95, v.z + cos * 9);
        cam.position.copy(s.pos);
        cam.up.set(0, 1, 0);
        cam.lookAt(s.look);
        cam.rotateZ(-c.yawRate * 0.035 * speed + (ride?.roll ?? 0) * 0.25);
        fov = 60 + speed * 12 + (c.nitroOn ? 15 : 0);
      } else {
        // From the seat: the head rides with the chassis, so the car stays put in view and the road moves
        const k = 1 - Math.exp(-7 * dt);
        const g = dt > 0 ? (c.forward - s.v) / Math.max(dt, 0.008) : 0;
        s.v = c.forward;
        s.gz += (Math.max(-1, Math.min(1, g / 45)) - s.gz) * k;
        s.gx += (Math.max(-1, Math.min(1, (c.yawRate * c.forward) / 38)) - s.gx) * k;
        chassis.set((ride?.pitch ?? 0) + rt.lean.pitch, 0, (ride?.roll ?? 0) + rt.lean.roll);
        // Thrown outwards in a corner, back under power, forward under brakes
        s.pos.copy(EYE).add(tmp.set(-s.gx * 0.028 + jx * 0.12, jy * 0.16, -s.gz * 0.03)).applyEuler(chassis);
        s.pos.y += ride?.heave ?? 0;
        s.pos.applyAxisAngle(UP, v.heading);
        s.pos.x += v.x;
        s.pos.z += v.z;
        cam.position.copy(s.pos);
        // Eyes lead into the corner and follow a slide
        let turn = s.dir - v.heading;
        turn = Math.atan2(Math.sin(turn), Math.cos(turn));
        s.eyes += (Math.max(-0.5, Math.min(0.5, turn * 0.8 + c.yawRate * 0.16)) - s.eyes) * k;
        cam.quaternion.setFromAxisAngle(UP, v.heading)
          .multiply(quat.setFromEuler(chassis))
          .multiply(quat.setFromAxisAngle(UP, Math.PI + s.eyes))
          .multiply(quat.setFromEuler(nod.set(-0.075 - Math.max(0, -s.gz) * 0.035 + jy * 0.12, 0, s.gx * 0.03 + jx * 0.1)));
        fov = 66 + speed * 14 + (c.nitroOn ? 13 : 0);
      }
      if (portrait) fov += 10;
    } else {
      if (!turntable.dragging) turntable.yaw += turntable.spin * dt;
      const podium = mode === "podium";
      // Camera stands inland looking up the bay, so the sun and the necklace of lamps stay in frame.
      const a = SHOWCASE.heading + Math.PI * (podium ? 0.12 : 1.19) + Math.sin(s.t * 0.1) * 0.16;
      const r = podium ? (portrait ? 15 : 11) : portrait ? 9.6 : 6.9;
      const h = podium ? 3 : 1.55 + Math.sin(s.t * 0.07) * 0.18;
      const ty = podium ? 1.7 : 0.62;
      s.pos.set(SHOWCASE.x + Math.sin(a) * r, h, SHOWCASE.z + Math.cos(a) * r);
      cam.position.copy(s.pos);
      cam.up.set(0, 1, 0);
      cam.lookAt(SHOWCASE.x, ty, SHOWCASE.z);
      fov = portrait ? 48 : 42;
      if (g.screen === "podium") oy = 0.13;
      else if (portrait) oy = g.screen === "menu" ? 0.2 : 0.24;
      else ox = -0.19;
    }

    s.fov = cut ? fov : damp(s.fov, fov, 5, dt);
    s.ox = cut ? ox : damp(s.ox, ox, 4, dt);
    s.oy = cut ? oy : damp(s.oy, oy, 4, dt);
    cam.fov = s.fov;
    // Slide the picture sideways so menus never cover the car.
    if (Math.abs(s.ox) + Math.abs(s.oy) > 0.001) cam.setViewOffset(size.width, size.height, s.ox * size.width, s.oy * size.height, size.width, size.height);
    else cam.clearViewOffset();
    cam.near = mode === "cockpit" ? 0.06 : 0.1;
    cam.far = 3200;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }, -1);
  return null;
}
