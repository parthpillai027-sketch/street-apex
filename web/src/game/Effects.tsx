"use client";
import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { projectToTrack, roadHeight } from "@apex/shared";
import { useAtmosphere } from "./atmosphere";

const MAX_P = 260;
const MAX_Q = 1400;

/** Particle pool: smoke puffs and sparks share one instanced draw call. */
const P = {
  pos: new Float32Array(MAX_P * 4), // xyz, size
  col: new Float32Array(MAX_P * 4),
  vel: new Float32Array(MAX_P * 3),
  life: new Float32Array(MAX_P),
  max: new Float32Array(MAX_P).fill(1),
  kind: new Uint8Array(MAX_P),
  head: 0,
};
/** Skid marks: a ring of quads laid on the road. */
const Q = { pos: new Float32Array(MAX_Q * 12), alpha: new Float32Array(MAX_Q * 4), head: 0, dirty: false };
const trail = new Map<string, { x: number; y: number; z: number; ex: number; ez: number; a: number }>();
const owed = new Map<number, number>();
const SMOKE = 0;
const SPARK = 1;

function spawn(kind: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, c: [number, number, number, number]) {
  const i = P.head;
  P.head = (i + 1) % MAX_P;
  P.pos.set([x, y, z, size], i * 4);
  P.col.set(c, i * 4);
  P.vel.set([vx, vy, vz], i * 3);
  P.life[i] = P.max[i] = life;
  P.kind[i] = kind;
}

function skid(key: string, x: number, z: number, vx: number, vz: number, width: number, alpha: number) {
  const sp = Math.hypot(vx, vz) || 1;
  const ex = (vz / sp) * width;
  const ez = (-vx / sp) * width;
  const last = trail.get(key);
  if (alpha <= 0) {
    trail.delete(key);
    return;
  }
  if (last) {
    if (Math.hypot(x - last.x, z - last.z) < 0.5) return;
  }
  const p = projectToTrack(x, z);
  const y = roadHeight(p.s, p.lateral) + 0.014;
  if (last) {
    const d = Math.hypot(x - last.x, z - last.z);
    if (d < 9) {
      const i = Q.head;
      Q.head = (i + 1) % MAX_Q;
      Q.pos.set([last.x - last.ex, last.y, last.z - last.ez, last.x + last.ex, last.y, last.z + last.ez, x + ex, y, z + ez, x - ex, y, z - ez], i * 12);
      Q.alpha.set([last.a, last.a, alpha, alpha], i * 4);
      Q.dirty = true;
    }
  }
  trail.set(key, { x, y, z, ex, ez, a: alpha });
}

/** Per-frame emission for one car: tyre smoke, skid marks, spray off the wet road. */
export function emitCar(id: number, x: number, z: number, h: number, vx: number, vz: number, slip: number, drifting: boolean, locking: boolean, nitro: boolean, dt: number) {
  const sin = Math.sin(h);
  const cos = Math.cos(h);
  const speed = Math.hypot(vx, vz);
  const slide = Math.max(drifting ? 0.35 : 0, Math.min(1, (Math.abs(slip) - 4.5) / 9)) * (speed > 6 ? 1 : 0);
  const marks = Math.max(slide, locking ? 0.35 : 0);
  for (const s of [1, -1]) {
    const wx = x + cos * 0.8 * s - sin * 1.8;
    const wz = z - sin * 0.8 * s - cos * 1.8;
    skid(`${id}${s}`, wx, wz, vx, vz, 0.19, marks > 0.05 ? marks * 0.75 : 0);
  }
  let n = (owed.get(id) ?? 0) + dt * (slide * 70 + (speed > 38 ? (speed / 95) * 26 : 0) + (nitro ? 14 : 0));
  while (n >= 1) {
    n--;
    const s = Math.random() < 0.5 ? 1 : -1;
    const wx = x + cos * 0.8 * s - sin * 2.08;
    const wz = z - sin * 0.8 * s - cos * 2.08;
    const r = () => Math.random() - 0.5;
    if (Math.random() < slide * 1.4) spawn(SMOKE, wx, 0.25, wz, vx * 0.22 + r() * 2.5, 0.9 + Math.random(), vz * 0.22 + r() * 2.5, 0.7 + Math.random() * 0.6, 0.9 + Math.random() * 0.6, [0.9, 0.86, 0.88, 0.2]);
    else spawn(SMOKE, wx, 0.3, wz, vx * 0.55 + r() * 2, 1.3 + Math.random() * 1.4, vz * 0.55 + r() * 2, 0.35 + Math.random() * 0.3, 0.34 + Math.random() * 0.2, [0.75, 0.78, 0.86, 0.13]);
  }
  owed.set(id, Math.min(n, 1));
}
emitCar.sparks = (x: number, z: number, h: number, side: number, vx: number, vz: number, power: number) => {
  const cos = Math.cos(h);
  const sin = Math.sin(h);
  for (let i = 0; i < Math.min(34, 6 + power * 1.6); i++) {
    const along = (Math.random() - 0.5) * 4;
    spawn(SPARK, x + cos * side + sin * along, 0.2 + Math.random() * 0.4, z - sin * side + cos * along,
      vx * 0.7 - cos * side * Math.random() * 9 + (Math.random() - 0.5) * 7, 1 + Math.random() * 6, vz * 0.7 + sin * side * Math.random() * 9 + (Math.random() - 0.5) * 7,
      0.07 + Math.random() * 0.07, 0.3 + Math.random() * 0.5, [6, 2.6, 0.7, 1]);
  }
};
/** Dust and chippings thrown up out of a pothole. */
emitCar.grit = (x: number, z: number, h: number, vx: number, vz: number, power: number) => {
  const r = () => Math.random() - 0.5;
  for (let i = 0; i < Math.min(9, 2 + power * 1.4); i++) {
    const s = Math.random() < 0.5 ? 0.8 : -0.8;
    const f = Math.random() < 0.5 ? 1.8 : -1.8;
    spawn(SMOKE, x + Math.cos(h) * s + Math.sin(h) * f, 0.1, z - Math.sin(h) * s + Math.cos(h) * f, vx * 0.35 + r() * 3, 1 + Math.random() * 2, vz * 0.35 + r() * 3, 0.18 + Math.random() * 0.25, 0.35 + Math.random() * 0.35, [0.55, 0.47, 0.38, 0.3]);
  }
};
export function clearEffects() {
  P.life.fill(0);
  P.pos.fill(0);
  Q.alpha.fill(0);
  Q.dirty = true;
  trail.clear();
}

export function Effects() {
  const a = useAtmosphere();
  const parts = useMemo(() => {
    const g = new THREE.InstancedBufferGeometry();
    const plane = new THREE.PlaneGeometry(1, 1);
    g.index = plane.index;
    g.setAttribute("position", plane.getAttribute("position"));
    g.setAttribute("uv", plane.getAttribute("uv"));
    g.setAttribute("iPos", new THREE.InstancedBufferAttribute(P.pos, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("iCol", new THREE.InstancedBufferAttribute(P.col.slice(), 4).setUsage(THREE.DynamicDrawUsage));
    g.instanceCount = MAX_P;
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uLight: { value: new THREE.Color() } },
      vertexShader: `attribute vec4 iPos; attribute vec4 iCol; varying vec4 vC; varying vec2 vUv; void main(){ vUv=uv; vC=iCol; vec4 mv=viewMatrix*vec4(iPos.xyz,1.); mv.xy+=position.xy*iPos.w; vC.a*=smoothstep(2.5,8.,-mv.z); gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `uniform vec3 uLight; varying vec4 vC; varying vec2 vUv; void main(){ float d=length(vUv-.5)*2.; float a=vC.a*pow(max(0.,1.-d),1.6)*1.5; if(a<.003) discard; vec3 c=vC.r>1.?vC.rgb:vC.rgb*uLight; gl_FragColor=vec4(c,a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }`,
    });
    return { g, m };
  }, []);
  const skids = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(Q.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aA", new THREE.BufferAttribute(Q.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const idx = new Uint32Array(MAX_Q * 6);
    for (let i = 0; i < MAX_Q; i++) idx.set([0, 1, 2, 0, 2, 3].map((k) => k + i * 4), i * 6);
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      vertexShader: `attribute float aA; varying float vA; void main(){ vA=aA; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `varying float vA; void main(){ gl_FragColor=vec4(.008,.007,.01,vA); }`,
    });
    return { g, m };
  }, []);
  useEffect(() => {
    parts.m.uniforms.uLight!.value.set(a.hemiSky).lerp(new THREE.Color(a.sun), 0.45).multiplyScalar(0.55 + a.hemi * 0.4);
  }, [a, parts]);
  useEffect(() => clearEffects, []);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const col = parts.g.getAttribute("iCol") as THREE.InstancedBufferAttribute;
    for (let i = 0; i < MAX_P; i++) {
      if (P.life[i]! <= 0) {
        P.pos[i * 4 + 3] = 0;
        continue;
      }
      P.life[i]! -= dt;
      const u = Math.max(0, P.life[i]! / P.max[i]!);
      for (let k = 0; k < 3; k++) P.pos[i * 4 + k]! += P.vel[i * 3 + k]! * dt;
      if (P.kind[i] === SMOKE) {
        P.pos[i * 4 + 3]! += dt * 2.6;
        const drag = Math.exp(-dt * 2.2);
        P.vel[i * 3]! *= drag;
        P.vel[i * 3 + 2]! *= drag;
      } else {
        P.vel[i * 3 + 1]! -= 16 * dt;
        if (P.pos[i * 4 + 1]! < 0.05) P.vel[i * 3 + 1] = Math.abs(P.vel[i * 3 + 1]!) * 0.4;
      }
      col.array[i * 4] = P.col[i * 4]!;
      col.array[i * 4 + 1] = P.col[i * 4 + 1]!;
      col.array[i * 4 + 2] = P.col[i * 4 + 2]!;
      col.array[i * 4 + 3] = P.col[i * 4 + 3]! * u;
    }
    parts.g.getAttribute("iPos").needsUpdate = true;
    col.needsUpdate = true;
    if (Q.dirty) {
      skids.g.getAttribute("position").needsUpdate = true;
      skids.g.getAttribute("aA").needsUpdate = true;
      Q.dirty = false;
    }
  });
  return (
    <>
      <mesh geometry={skids.g} material={skids.m} frustumCulled={false} layers={1} renderOrder={1} />
      <mesh geometry={parts.g} material={parts.m} frustumCulled={false} layers={1} renderOrder={10} />
    </>
  );
}
