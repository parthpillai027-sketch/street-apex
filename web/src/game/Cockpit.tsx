"use client";
import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { gearbox, kmh, type Livery } from "@apex/shared";
import { box, merge, rod, tinted } from "./geo";
import { rt } from "./runtime";

/** The driver's eyes, in the car's own space: x left, y up, z forward */
export const EYE = new THREE.Vector3(0, 0.852, -0.1);
const HUB = new THREE.Vector3(0, 0.742, 0.4);
/** Leaned back to face the driver */
const TILT = 0.3;
/** Wheel turn at full lock, radians */
const LOCK = 1.1;
const GRIP = 0.135;
const W = 256;
const H = 128;

export const haloHoop = (r: number, paint: string, lift = 0) => tinted(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
  new THREE.Vector3(0.3, 0.72, -0.42), new THREE.Vector3(0.315, 0.86 + lift, -0.2), new THREE.Vector3(0.27, 0.905 + lift, 0.2),
  new THREE.Vector3(0.12, 0.915 + lift, 0.5), new THREE.Vector3(0, 0.915 + lift, 0.55), new THREE.Vector3(-0.12, 0.915 + lift, 0.5),
  new THREE.Vector3(-0.27, 0.905 + lift, 0.2), new THREE.Vector3(-0.315, 0.86 + lift, -0.2), new THREE.Vector3(-0.3, 0.72, -0.42),
]), 48, r, 10), paint);

function buildWheel(accent: string) {
  const c = "#17181d";
  const button = (x: number, y: number, col: string) => tinted(new THREE.CylinderGeometry(0.0075, 0.0085, 0.012, 14).rotateX(Math.PI / 2).translate(x, y, -0.022), col);
  const dial = (x: number, y: number, col: string) => tinted(new THREE.CylinderGeometry(0.011, 0.013, 0.014, 18).rotateX(Math.PI / 2).translate(x, y, -0.022), col);
  const side = (s: number) => [
    // moulded grip, thicker at the thumb rest
    tinted(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * 0.085, 0.066, 0), new THREE.Vector3(s * 0.128, 0.06, 0), new THREE.Vector3(s * 0.143, 0.02, 0),
      new THREE.Vector3(s * 0.138, -0.035, 0), new THREE.Vector3(s * 0.112, -0.07, 0), new THREE.Vector3(s * 0.07, -0.074, 0),
    ]), 28, 0.0165, 12), c),
    // shift paddle behind
    box(0.05, 0.05, 0.004, s * 0.095, 0.02, 0.035, "#6a6d76"),
    // left hand sees +x
    button(s * 0.092, 0.047, s > 0 ? "#22c55e" : "#ef3340"), button(s * 0.108, 0.022, s > 0 ? "#ffc61a" : "#2f8dff"), button(s * 0.104, -0.006, "#e9e4da"),
    dial(s * 0.062, -0.044, accent),
  ];
  return merge([
    box(0.19, 0.135, 0.03, 0, -0.003, 0, c),
    box(0.115, 0.064, 0.006, 0, 0.022, -0.016, "#050507"),
    box(0.06, 0.012, 0.004, 0, -0.022, -0.017, accent),
    dial(0, -0.05, "#e9e4da"), button(0.03, -0.056, "#ff7a1f"), button(-0.03, -0.056, "#b14dff"),
    // quick release and column
    tinted(new THREE.CylinderGeometry(0.022, 0.028, 0.16, 18).rotateX(Math.PI / 2).translate(0, 0, 0.09), "#3a3c44"),
    ...side(1), ...side(-1),
  ]);
}

/** A closed glove round one grip, thumb over the front */
function buildGlove(s: number, accent: string) {
  const k = "#ece7db";
  const parts = [
    tinted(new THREE.SphereGeometry(1, 18, 12).scale(0.031, 0.046, 0.03).translate(s * 0.012, 0, 0.012), k),
    tinted(new THREE.CapsuleGeometry(0.0115, 0.036, 4, 10).rotateZ(s * 0.9).translate(s * -0.012, 0.028, -0.021), k),
    box(0.03, 0.03, 0.004, s * 0.02, 0.004, -0.018, accent, 0, 0.1),
  ];
  for (let i = 0; i < 4; i++) parts.push(tinted(new THREE.CapsuleGeometry(0.0105, 0.03, 4, 10).rotateZ(Math.PI / 2).rotateY(s * 0.35).translate(s * -0.004, 0.026 - i * 0.021, -0.02 + Math.abs(i - 1.5) * 0.002), i % 2 ? k : "#ded8ca"));
  return merge(parts);
}

/** What the driver sees of their own car: wheel, live display, gloves and forearms. Lives in the chassis group. */
export function Cockpit({ look }: { look: Livery }) {
  const wheel = useRef<THREE.Group>(null);
  const arms = useRef<(THREE.Mesh | null)[]>([]);
  const kit = useMemo(() => {
    const el = document.createElement("canvas");
    el.width = W;
    el.height = H;
    const map = new THREE.CanvasTexture(el);
    map.colorSpace = THREE.SRGBColorSpace;
    return {
      rim: buildWheel(look.accent), gloves: [buildGlove(1, look.accent), buildGlove(-1, look.accent)],
      arm: merge([rod([0, 0, 0], [0, 0, 1], 0.038, 0.028, look.body, 16), rod([0, 0, 0.86], [0, 0, 1], 0.033, 0.031, look.accent, 16)]),
      // The rim of the cockpit opening, padded
      // Slimmer and a touch higher than the real hoop, so it frames the road instead of hiding it
      halo: haloHoop(0.015, "#1b1c21", 0.03),
      well: tinted(new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2).scale(0.24, 1, 0.47).translate(0, 0.699, 0.12), "#08090b"),
      collar: tinted(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.25, 0.69, -0.3), new THREE.Vector3(0.262, 0.695, 0.1), new THREE.Vector3(0.21, 0.69, 0.46), new THREE.Vector3(0, 0.685, 0.6),
        new THREE.Vector3(-0.21, 0.69, 0.46), new THREE.Vector3(-0.262, 0.695, 0.1), new THREE.Vector3(-0.25, 0.69, -0.3),
      ]), 40, 0.02, 10), "#121318"),
      soft: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, envMapIntensity: 0.8 }),
      hard: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.15 }),
      ctx: el.getContext("2d")!, map, screen: new THREE.MeshBasicMaterial({ map, toneMapped: false }),
    };
  }, [look]);
  useEffect(() => () => {
    for (const g of [kit.rim, ...kit.gloves, kit.arm, kit.collar, kit.halo, kit.well, kit.soft, kit.hard, kit.map, kit.screen]) g.dispose();
  }, [kit]);

  const shown = useRef("");
  const turn = useRef(0);
  const v = useMemo(() => ({ hand: new THREE.Vector3(), elbow: new THREE.Vector3(), z: new THREE.Vector3(0, 0, 1) }), []);
  useFrame((_, dt) => {
    const c = rt.car;
    // Kerbs, potholes and speed all come up through the column
    const buzz = (Math.sin(performance.now() * 0.09) * 0.012 * Math.min(1, Math.abs(c.forward) / 90) + rt.shake * Math.sin(performance.now() * 0.07) * 0.12);
    turn.current += (-c.steer * LOCK - turn.current) * (1 - Math.exp(-Math.min(dt, 0.1) * 22));
    const g = wheel.current;
    if (g) g.rotation.set(TILT, 0, turn.current + buzz);
    arms.current.forEach((a, i) => {
      if (!a || !g) return;
      const s = i ? -1 : 1;
      v.hand.set(s * (GRIP + 0.008), -0.012, 0.004).applyEuler(g.rotation).add(HUB);
      v.elbow.set(s * 0.225, 0.69, 0.03);
      const l = v.hand.distanceTo(v.elbow) - 0.02;
      a.position.copy(v.elbow);
      a.quaternion.setFromUnitVectors(v.z, v.hand.sub(v.elbow).normalize());
      a.scale.set(1, 1, l);
    });

    const box_ = gearbox(rt.spec, c.forward);
    const gear = box_.gear < 0 ? "R" : box_.gear === 0 ? "N" : String(box_.gear);
    const lit = Math.round(Math.max(0, (box_.rpm - 0.3) / 0.7) * 12);
    const key = `${gear} ${Math.round(kmh(Math.abs(c.forward)) / 2) * 2} ${lit} ${Math.round(c.nitro * 20)} ${rt.position}`;
    if (key === shown.current) return;
    shown.current = key;
    const x = kit.ctx;
    x.fillStyle = "#07080b";
    x.fillRect(0, 0, W, H);
    for (let i = 0; i < 12; i++) {
      x.fillStyle = i < lit ? (i < 5 ? "#36e07f" : i < 9 ? "#ff4338" : "#b56bff") : "#23252c";
      x.beginPath();
      x.arc(18 + i * 20, 13, 7, 0, 7);
      x.fill();
    }
    x.textBaseline = "middle";
    x.textAlign = "center";
    x.fillStyle = "#ffc61a";
    x.font = "900 76px 'Saira Variable', sans-serif";
    x.fillText(gear, W / 2, 72);
    x.fillStyle = "#fff4e2";
    x.font = "700 34px 'Saira Variable', sans-serif";
    x.fillText(key.split(" ")[1]!, 48, 62);
    x.fillText(`P${rt.position}`, 208, 62);
    x.fillStyle = "#23252c";
    x.fillRect(10, 112, W - 20, 9);
    x.fillStyle = "#45c8ff";
    x.fillRect(10, 112, (W - 20) * c.nitro, 9);
    kit.map.needsUpdate = true;
  });

  return (
    <group>
      <mesh geometry={kit.collar} material={kit.soft} />
      <mesh geometry={kit.halo} material={kit.soft} />
      <mesh geometry={kit.well} material={kit.soft} />
      <group ref={wheel} position={HUB}>
        <mesh geometry={kit.rim} material={kit.hard} />
        <mesh position={[0, 0.022, -0.0195]} rotation-y={Math.PI} material={kit.screen}><planeGeometry args={[0.109, 0.0585]} /></mesh>
        {kit.gloves.map((g, i) => <mesh key={i} geometry={g} material={kit.soft} position={[(i ? -1 : 1) * GRIP, -0.005, 0]} />)}
      </group>
      {[0, 1].map((i) => <mesh key={i} ref={(el) => void (arms.current[i] = el)} geometry={kit.arm} material={kit.soft} />)}
    </group>
  );
}
