"use client";
import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { CARS, FLAG_BRAKE, FLAG_DRIFT, FLAG_NITRO, gridSlot, type RoomPlayer } from "@apex/shared";
import { turntable } from "./CameraRig";
import { audio } from "./audio";
import { F1Car, type CarHandle } from "./F1Car";
import { emitCar } from "./Effects";
import { SHOWCASE, rt } from "./runtime";
import { field, useGame } from "./store";

export function PlayerCar() {
  const carId = useGame((s) => s.carId);
  const livery = useGame((s) => s.livery);
  const cockpit = useGame((s) => s.camera === "cockpit");
  const ref = useRef<CarHandle>(null);
  const light = useRef<THREE.SpotLight>(null);
  useEffect(() => {
    if (light.current && ref.current) {
      ref.current.group.add(light.current.target);
      light.current.target.position.set(0, 0, 16);
    }
  }, []);
  const lastV = useRef(0);
  useFrame((_, dt) => {
    const h = ref.current;
    if (!h) return;
    const c = rt.car;
    h.group.position.set(rt.view.x, 0, rt.view.z);
    h.group.rotation.y = rt.view.heading;
    const p = h.pose;
    p.steer = c.steer;
    p.speed = c.forward;
    p.nitro = c.nitroOn;
    p.brake = c.braking;
    const long = (c.forward - lastV.current) / Math.max(dt, 0.008);
    lastV.current = c.forward;
    p.roll = Math.max(-0.05, Math.min(0.05, c.yawRate * c.forward * 0.0009));
    p.pitch = Math.max(-0.018, Math.min(0.026, -long * 0.0005));
    if (rt.live) emitCar(rt.slot, rt.view.x, rt.view.z, rt.view.heading, c.vx, c.vz, c.slip, c.drifting, c.braking && c.forward > 45, c.nitroOn, dt);
    if (rt.hit > 4) emitCar.sparks(rt.view.x, rt.view.z, rt.view.heading, rt.hitSide, c.vx, c.vz, rt.hit);
    rt.hit = 0;
    const ride = p.ride;
    rt.ride = ride;
    if (rt.live && ride.jolt > 1.2 && c.forward > 4) {
      rt.shake = Math.min(1, rt.shake + ride.jolt * 0.05);
      audio.pothole(ride.jolt);
      emitCar.grit(rt.view.x, rt.view.z, rt.view.heading, c.vx, c.vz, ride.jolt);
      // The plank strikes the road
      if (ride.jolt > 4 && c.forward > 40) emitCar.sparks(rt.view.x, rt.view.z, rt.view.heading, 0, c.vx, c.vz, ride.jolt * 0.8);
    }
    ride.jolt = 0;
  });
  return (
    <F1CarWithLight carId={carId} livery={livery} hideDriver={cockpit} carRef={ref} light={light} />
  );
}

function F1CarWithLight({ carId, livery, hideDriver, carRef, light }: { carId: RoomPlayer["carId"]; livery: number; hideDriver: boolean; carRef: React.RefObject<CarHandle | null>; light: React.RefObject<THREE.SpotLight | null> }) {
  const tod = useGame((s) => s.timeOfDay);
  useFrame(() => {
    const l = light.current;
    if (!l) return;
    l.position.set(rt.view.x + Math.sin(rt.view.heading) * 2.2, 0.9, rt.view.z + Math.cos(rt.view.heading) * 2.2);
  });
  return (
    <>
      <F1Car ref={carRef} carId={carId} livery={livery} hideDriver={hideDriver} onRoad />
      <spotLight ref={light} color="#ffe9c9" intensity={tod === "golden" || tod === "overcast" ? 0 : tod === "dusk" ? 160 : 420} distance={85} angle={0.5} penumbra={0.8} decay={1.5} />
    </>
  );
}

export function RemoteCars() {
  const cars = useGame(field);
  const me = useGame((s) => s.playerId);
  return cars.filter((p) => p.id !== me).map((p) => <RemoteCar key={p.id} player={p} />);
}

function RemoteCar({ player }: { player: RoomPlayer }) {
  const ref = useRef<CarHandle>(null);
  const spec = CARS[player.carId];
  const label = useMemo(() => {
    const el = document.createElement("canvas");
    el.width = 512;
    el.height = 96;
    const c = el.getContext("2d")!;
    c.font = `650 52px "Saira Variable", sans-serif`;
    const w = Math.min(490, c.measureText(player.name).width + 62);
    c.fillStyle = "rgba(20,13,28,.72)";
    c.beginPath();
    c.roundRect(256 - w / 2, 12, w, 72, 20);
    c.fill();
    c.fillStyle = spec.liveries[player.livery]!.glow;
    c.fillRect(256 - w / 2 + 16, 30, 8, 36);
    c.fillStyle = "#fff4e2";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(player.name, 264, 50, 430);
    const t = new THREE.CanvasTexture(el);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [player.name, player.livery, spec]);
  useEffect(() => () => label.dispose(), [label]);

  useFrame((_, dt) => {
    const h = ref.current;
    if (!h) return;
    const v = rt.remotes.get(player.slot)?.view;
    if (!v) {
      const g = gridSlot(player.slot);
      h.group.position.set(g.x, 0, g.z);
      h.group.rotation.y = g.heading;
      return;
    }
    h.group.position.set(v.x, 0, v.z);
    h.group.rotation.y = v.heading;
    const fwd = v.vx * Math.sin(v.heading) + v.vz * Math.cos(v.heading);
    const slip = v.vx * Math.cos(v.heading) - v.vz * Math.sin(v.heading);
    h.pose.steer = v.steer;
    h.pose.speed = fwd;
    h.pose.nitro = (v.flags & FLAG_NITRO) > 0;
    h.pose.brake = (v.flags & FLAG_BRAKE) > 0;
    emitCar(player.slot, v.x, v.z, v.heading, v.vx, v.vz, slip, (v.flags & FLAG_DRIFT) > 0, h.pose.brake && fwd > 45, h.pose.nitro, dt);
  });
  return (
    <>
      <F1Car ref={ref} carId={player.carId} livery={player.livery} onRoad rival />
      <NameTag slot={player.slot} map={label} />
    </>
  );
}

function NameTag({ slot, map }: { slot: number; map: THREE.Texture }) {
  const ref = useRef<THREE.Sprite>(null);
  useFrame(({ camera }) => {
    const v = rt.remotes.get(slot)?.view;
    const s = ref.current;
    if (!s) return;
    s.visible = !!v;
    if (!v) return;
    s.position.set(v.x, 1.5, v.z);
    const d = camera.position.distanceTo(s.position);
    s.position.y += 0.03 * d;
    // Holds its size on screen, so the name stays readable up the road
    const k = 0.05 * Math.min(120, Math.max(7, d));
    s.scale.set(k * 5.33, k, 1);
    s.material.opacity = d > 260 ? 0 : 1;
  });
  return (
    <sprite ref={ref} layers={1} renderOrder={20}>
      <spriteMaterial map={map} transparent depthWrite={false} toneMapped={false} fog={false} />
    </sprite>
  );
}

export function GhostCar() {
  const ref = useRef<CarHandle>(null);
  const [carId, livery] = [rt.ghost?.carId ?? "malabar", rt.ghost?.livery ?? 0];
  useFrame(() => {
    const h = ref.current;
    if (!h) return;
    const v = rt.ghostView;
    // Gone before its bodywork could touch a real one: two cars must never share a space.
    h.group.visible = !!v && [rt.view, ...[...rt.remotes.values()].flatMap((r) => r.view ?? [])].every((c) => Math.hypot(v.x - c.x, v.z - c.z) > 6.7);
    if (!v) return;
    h.group.position.set(v.x, 0, v.z);
    h.group.rotation.y = v.heading;
    h.pose.speed = 60;
  });
  return <F1Car ref={ref} carId={carId} livery={livery} ghost onRoad />;
}

export function ShowcaseCar() {
  const carId = useGame((s) => s.carId);
  const livery = useGame((s) => s.livery);
  const ref = useRef<CarHandle>(null);
  useFrame(() => {
    const h = ref.current;
    if (!h) return;
    h.group.position.set(SHOWCASE.x, 0, SHOWCASE.z);
    h.group.rotation.y = SHOWCASE.heading + turntable.yaw;
    h.pose.steer = Math.sin(turntable.yaw) * 0.5;
    // Keep the shadow light centred on the car being shown.
    rt.view.x = SHOWCASE.x;
    rt.view.z = SHOWCASE.z;
  });
  return <F1Car ref={ref} carId={carId} livery={livery} onRoad />;
}

export function Podium() {
  const results = useGame((s) => s.room?.results);
  const top = (results ?? []).filter((r) => !r.dnf).slice(0, 3);
  const place = [{ x: 0, h: 1.15 }, { x: 4.3, h: 0.7 }, { x: -4.3, h: 0.4 }];
  useFrame(() => {
    rt.view.x = SHOWCASE.x;
    rt.view.z = SHOWCASE.z;
  });
  return (
    <group position={[SHOWCASE.x, 0, SHOWCASE.z]} rotation-y={SHOWCASE.heading}>
      {top.map((r, i) => {
        const { x, h } = place[i]!;
        const glow = CARS[r.carId].liveries[r.livery]!.glow;
        return (
          <group key={r.playerId} position={[x, 0, i ? -0.8 : 0]}>
            <mesh position-y={h / 2} castShadow receiveShadow>
              <boxGeometry args={[3.7, h, 6]} />
              <meshStandardMaterial color="#1b1424" roughness={0.3} metalness={0.4} />
            </mesh>
            <mesh position={[0, h - 0.06, 3.02]}>
              <boxGeometry args={[3.7, 0.07, 0.04]} />
              <meshBasicMaterial color={new THREE.Color(glow).multiplyScalar(2.4)} toneMapped={false} />
            </mesh>
            <group position-y={h} rotation-y={x === 0 ? 0 : -Math.sign(x) * 0.16}>
              <F1Car carId={r.carId} livery={r.livery} />
            </group>
          </group>
        );
      })}
    </group>
  );
}
