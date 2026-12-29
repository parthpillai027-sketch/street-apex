"use client";
import { forwardRef, useImperativeHandle, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { CARS, type CarId, type CarSpec, type Livery } from "@apex/shared";
import { box, canvasTexture, loft, merge, rod, tinted, type Section } from "./geo";

/** Written every frame by whoever drives the car. */
export interface CarPose {
  steer: number;
  speed: number;
  nitro: boolean;
  brake: boolean;
  /** radians */
  roll: number;
  pitch: number;
}
export const restPose = (): CarPose => ({ steer: 0, speed: 0, nitro: false, brake: false, roll: 0, pitch: 0 });

const WHEEL_R = 0.36;
const FRONT_Z = 1.62;
const REAR_Z = -1.62;
const CARBON = "#15161a";

/** Hand-built open-wheeler: lofted tub, pods and engine cover plus wings, halo and floor. */
function buildBody(spec: CarSpec, l: Livery) {
  const { nose, pods, fin, wing } = spec.shape;
  const body = new THREE.Color(l.body);
  const accent = new THREE.Color(l.accent);
  const nz = 0.95 + 1.62 * nose;
  const white = new THREE.Color("#f4efe6");
  const pinstripe = (z: number, y: number, at: number, slope: number, w: number) => Math.abs(y - (at + z * slope)) < w;

  const tub: Section[] = [
    { z: nz, y: 0.27, w: 0.07, h: 0.035 },
    { z: nz - 0.28, y: 0.31, w: 0.14, h: 0.075, n: 2.8 },
    { z: nz - 0.8, y: 0.38, w: 0.19, h: 0.13, n: 3 },
    { z: 1.05, y: 0.45, w: 0.26, h: 0.19, n: 3.2 },
    { z: 0.5, y: 0.49, w: 0.34, h: 0.235, n: 3 },
    { z: 0.05, y: 0.49, w: 0.38, h: 0.23, n: 3 },
    { z: -0.45, y: 0.52, w: 0.38, h: 0.27, n: 2.8 },
    { z: -1.0, y: 0.52, w: 0.31, h: 0.27, n: 2.5 },
    { z: -1.6, y: 0.47, w: 0.18, h: 0.2, n: 2.3 },
    { z: -2.2, y: 0.42, w: 0.09, h: 0.1 },
  ];
  const cover: Section[] = [
    { z: -0.12, y: 0.86, w: 0.13, h: 0.14, n: 2.6 },
    { z: -0.4, y: 0.84, w: 0.15, h: 0.17, n: 2.6 },
    { z: -0.95, y: 0.73, w: 0.15, h: 0.2, n: 2.4 },
    { z: -1.6, y: 0.58, w: 0.09, h: 0.17, n: 2.2 },
    { z: -2.15, y: 0.46, w: 0.05, h: 0.08 },
  ];
  const pod = (side: number): Section[] => [
    { z: 0.42, x: side * 0.56, y: 0.44, w: 0.23 * pods, h: 0.15, n: 4 },
    { z: 0.25, x: side * 0.58, y: 0.43, w: 0.27 * pods, h: 0.185, n: 3.6 },
    { z: -0.35, x: side * 0.56, y: 0.4, w: 0.28 * pods, h: 0.19, n: 3 },
    { z: -1.0, x: side * 0.44, y: 0.35, w: 0.24 * pods, h: 0.16, n: 2.6 },
    { z: -1.75, x: side * 0.22, y: 0.3, w: 0.12, h: 0.1, n: 2.3 },
  ];
  const tubPaint = (x: number, y: number, z: number) => {
    if (z > nz - 0.34) return accent;
    if (Math.abs(x) < 0.035 && y > 0.4 && z > 0.6) return white;
    if (z > 0.2 && pinstripe(z, y, 0.5, -0.06, 0.028)) return accent;
    return body;
  };
  const podPaint = (_x: number, y: number, z: number) => {
    const line = 0.3 - z * 0.13;
    if (y < line) return accent;
    return y < line + 0.03 ? white : body;
  };
  const coverPaint = (_x: number, y: number, z: number) => (z < -0.75 - (y - 0.5) * 0.8 ? accent : body);

  const paint = [
    loft(tub, tubPaint, 44, 14),
    loft(cover, coverPaint, 32, 18),
    loft(pod(1), podPaint, 56, 22),
    loft(pod(-1), podPaint, 56, 22),
    // front wing mainplane tips and endplates
    ...[1, -1].flatMap((s) => [
      box(0.03, 0.2, 0.52, s * 0.98, 0.22, nz - 0.1, l.accent, s * 0.06),
      box(0.36, 0.022, 0.15, s * 0.74, 0.255, nz - 0.2, l.body, s * -0.12, -0.32),
      box(0.3, 0.02, 0.12, s * 0.77, 0.315, nz - 0.33, l.accent, s * -0.12, -0.45),
      // mirrors
      box(0.17, 0.075, 0.07, s * 0.56, 0.78, 0.42, l.body),
    ]),
  ];

  const rw = -2.28;
  const rh = wing === "blade" ? 0.92 : 0.98;
  const wingW = wing === "twin" ? 1.12 : 1.04;
  const flap = (y: number, z: number, d: number, pitch: number, c: string) => box(wingW, 0.026, d, 0, y, z, c, 0, pitch);
  paint.push(flap(rh, rw, 0.34, 0.16, l.body), flap(rh + 0.085, rw - 0.17, 0.2, 0.55, l.accent));
  if (wing === "twin") paint.push(flap(rh - 0.24, rw - 0.02, 0.22, 0.25, l.accent));
  for (const s of [1, -1]) {
    const h = wing === "blade" ? 0.36 : 0.42;
    paint.push(box(0.022, h, 0.52, (s * wingW) / 2, rh - h / 2 + 0.13, rw - 0.04, l.body));
    paint.push(box(0.026, 0.09, 0.52, (s * wingW) / 2, rh + 0.09, rw - 0.04, l.accent));
  }
  if (fin) {
    const sh = new THREE.Shape();
    sh.moveTo(-0.55, 0.86).lineTo(-1.05, 1.02).lineTo(-1.95, 0.98).lineTo(-2.02, 0.5).lineTo(-1.2, 0.66).closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.022, bevelEnabled: false });
    g.rotateY(-Math.PI / 2).translate(0.011, 0, 0);
    paint.push(tinted(g, (_x, _y, z) => (z < -1.5 ? accent : body)));
  }

  const c = CARBON;
  const carbon = [
    // floor and plank
    box(1.42, 0.03, 2.5, 0, 0.12, -0.42, c), box(0.9, 0.03, 0.9, 0, 0.12, 1.0, c), box(0.3, 0.04, 3.4, 0, 0.09, -0.1, "#3a2c1e"),
    // front wing
    box(1.94, 0.022, 0.3, 0, 0.165, nz - 0.06, c, 0, -0.06), box(1.86, 0.018, 0.15, 0, 0.205, nz - 0.2, c, 0, -0.22),
    // diffuser
    box(1.05, 0.02, 0.62, 0, 0.24, -2.02, c, 0, 0.42),
    ...[-0.5, -0.25, 0, 0.25, 0.5].map((x) => box(0.014, 0.17, 0.55, x, 0.2, -2.06, c)),
    // halo
    tinted(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.33, 0.74, -0.42), new THREE.Vector3(0.35, 0.9, -0.12), new THREE.Vector3(0.25, 0.97, 0.3),
      new THREE.Vector3(0, 0.98, 0.52), new THREE.Vector3(-0.25, 0.97, 0.3), new THREE.Vector3(-0.35, 0.9, -0.12), new THREE.Vector3(-0.33, 0.74, -0.42),
    ]), 36, 0.034, 8), c),
    rod([0, 0.97, 0.51], [0, 0.66, 0.74], 0.022, 0.034, c),
    // cockpit hole, air intake, pod inlets
    tinted(new THREE.SphereGeometry(1, 20, 10).scale(0.25, 0.05, 0.42).translate(0, 0.735, 0.08), "#08080a"),
    tinted(new THREE.SphereGeometry(1, 14, 8).scale(0.1, 0.1, 0.03).translate(0, 0.86, -0.1), "#050506"),
    ...[1, -1].flatMap((s) => [
      box(0.34 * pods, 0.19, 0.02, s * 0.56, 0.44, 0.425, "#050506"),
      rod([s * 0.4, 0.66, 0.36], [s * 0.52, 0.77, 0.42], 0.01, 0.01, c),
      // floor edge fences
      box(0.02, 0.1, 1.5, s * 0.72, 0.16, -0.3, c),
      // suspension: wishbones front and rear
      rod([s * 0.22, 0.5, 1.35], [s * 0.72, 0.44, FRONT_Z], 0.016, 0.016, c), rod([s * 0.2, 0.46, 1.85], [s * 0.72, 0.44, FRONT_Z], 0.016, 0.016, c),
      rod([s * 0.2, 0.3, 1.4], [s * 0.72, 0.25, FRONT_Z], 0.016, 0.016, c), rod([s * 0.2, 0.3, 1.85], [s * 0.72, 0.25, FRONT_Z], 0.016, 0.016, c),
      rod([s * 0.2, 0.5, -1.3], [s * 0.68, 0.46, REAR_Z], 0.018, 0.018, c), rod([s * 0.12, 0.48, -1.95], [s * 0.68, 0.46, REAR_Z], 0.018, 0.018, c),
      rod([s * 0.2, 0.28, -1.35], [s * 0.68, 0.26, REAR_Z], 0.018, 0.018, c), rod([s * 0.12, 0.3, -1.95], [s * 0.68, 0.26, REAR_Z], 0.018, 0.018, c),
      // rear wing pylons
      wing === "swan"
        ? rod([s * 0.16, 0.5, -1.95], [s * 0.16, rh + 0.1, rw + 0.14], 0.018, 0.014, c)
        : rod([s * 0.1, 0.45, -2.1], [s * 0.1, rh, rw], 0.02, 0.016, c),
    ]),
    // exhaust
    tinted(new THREE.CylinderGeometry(0.07, 0.075, 0.24, 14, 1, true).rotateX(Math.PI / 2).translate(0, 0.55, -2.2), "#3a3532"),
  ];

  // Thin light lines: floor edge, nose tip, wing endplates.
  const glow = [
    ...[1, -1].flatMap((s) => [
      box(0.018, 0.018, 2.3, s * 0.74, 0.13, -0.42),
      box(0.012, 0.035, 0.44, s * 0.998, 0.3, nz - 0.1),
      box(0.012, 0.018, 0.46, (s * wingW) / 2 + s * 0.014, rh + 0.03, rw - 0.04),
    ]),
  ];
  const helmet = merge([
    tinted(new THREE.SphereGeometry(0.145, 22, 16).scale(1, 1.02, 1.14).translate(0, 0.83, -0.02), (_x, y) => (y > 0.9 ? accent : y > 0.875 ? white : body)),
    tinted(new THREE.SphereGeometry(0.149, 20, 10, Math.PI * 0.12, Math.PI * 0.76, Math.PI * 0.36, Math.PI * 0.2).scale(1, 1.02, 1.14).translate(0, 0.83, -0.018), "#0a0c14"),
  ]);
  return { paint: merge(paint), carbon: merge(carbon), glow: merge(glow), helmet, tail: box(0.1, 0.12, 0.03, 0, 0.36, -2.4) };
}

function buildWheel(width: number) {
  const w = width / 2;
  const r = WHEEL_R;
  const tyre = new THREE.LatheGeometry(
    [[0.215, -w], [r - 0.05, -w], [r - 0.012, -w + 0.03], [r, -w + 0.07], [r, w - 0.07], [r - 0.012, w - 0.03], [r - 0.05, w], [0.215, w]].map(([x, y]) => new THREE.Vector2(x, y)), 32,
  ).rotateZ(Math.PI / 2);
  const parts = [tinted(tyre, "#101012")];
  // Coloured compound band and a turbine-style cover
  for (const s of [1, -1]) {
    parts.push(tinted(new THREE.TorusGeometry(r - 0.075, 0.007, 4, 36).rotateY(Math.PI / 2).translate(s * (w + 0.001), 0, 0), "#ffc61a"));
    parts.push(tinted(new THREE.CylinderGeometry(0.215, 0.2, 0.02, 28).rotateZ(Math.PI / 2).translate(s * (w - 0.035), 0, 0), "#24262c"));
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      parts.push(tinted(new THREE.BoxGeometry(0.012, 0.15, 0.03).translate(0, 0.12, 0).rotateX(a).translate(s * (w - 0.02), 0, 0), "#8d9099"));
    }
  }
  return merge(parts);
}

let shared: { front: THREE.BufferGeometry; rear: THREE.BufferGeometry; flame: THREE.BufferGeometry; shadow: THREE.Texture } | null = null;
function sharedParts() {
  shared ??= {
    front: buildWheel(0.3),
    rear: buildWheel(0.4),
    flame: new THREE.ConeGeometry(0.12, 1, 16, 6, true).translate(0, 0.5, 0).rotateX(-Math.PI / 2),
    shadow: canvasTexture(128, 256, (c) => {
      c.fillStyle = "#000";
      c.fillRect(0, 0, 128, 256);
      c.filter = "blur(14px)";
      c.fillStyle = "#fff";
      c.fillRect(26, 30, 76, 196);
    }),
  };
  return shared;
}

const cache = new Map<string, ReturnType<typeof buildBody>>();
function bodyFor(spec: CarSpec, livery: number) {
  const key = `${spec.id}-${livery}`;
  let b = cache.get(key);
  if (!b) cache.set(key, (b = buildBody(spec, spec.liveries[livery] ?? spec.liveries[0])));
  return b;
}

const flameShader = {
  uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color("#6fd3ff") }, uPower: { value: 0 } },
  vertexShader: `varying float vL; varying vec3 vN; varying vec3 vV; void main(){ vL=-position.z; vec4 mv=modelViewMatrix*vec4(position,1.); vN=normalize(normalMatrix*normal); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }`,
  fragmentShader: `uniform vec3 uColor; uniform float uPower; uniform float uTime; varying float vL; varying vec3 vN; varying vec3 vV;
    void main(){ float core=pow(abs(dot(vN,vV)),1.4); float f=.75+.25*sin(uTime*90.+vL*26.); float a=(1.-vL)*core*f*uPower; vec3 c=mix(vec3(1.,.95,.9),uColor,smoothstep(0.,.45,vL)); gl_FragColor=vec4(c*3.2*a,a); }`,
};

export interface CarHandle {
  group: THREE.Group;
  pose: CarPose;
}

export const F1Car = forwardRef<CarHandle, { carId: CarId; livery: number; ghost?: boolean; hideDriver?: boolean }>(function F1Car(
  { carId, livery, ghost = false, hideDriver = false }, ref,
) {
  const spec = CARS[carId];
  const look = spec.liveries[livery] ?? spec.liveries[0];
  const geo = useMemo(() => bodyFor(spec, livery), [spec, livery]);
  const parts = useMemo(sharedParts, []);
  const mats = useMemo(() => {
    if (ghost) {
      const g = new THREE.MeshBasicMaterial({ color: "#9fe8ff", transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending });
      return { paint: g, carbon: g, tyre: g, glow: g, tail: g };
    }
    // A little of the livery's own colour always shows, so cars stay readable under purple skies.
    const lift = (m: THREE.MeshStandardMaterial, k: number) => {
      m.onBeforeCompile = (sh) => {
        sh.fragmentShader = sh.fragmentShader.replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vColor.rgb*${k.toFixed(2)};`);
      };
      return m;
    };
    return {
      paint: lift(new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: 0.25 + 0.2 * look.gloss, roughness: 0.62 - 0.34 * look.gloss, clearcoat: look.gloss, clearcoatRoughness: 0.08, envMapIntensity: 1.5 }), 0.24),
      carbon: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.4, roughness: 0.42, envMapIntensity: 1.2 }),
      tyre: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.1, roughness: 0.72 }),
      glow: new THREE.MeshBasicMaterial({ color: new THREE.Color(look.glow).multiplyScalar(2.4), toneMapped: false }),
      tail: new THREE.MeshBasicMaterial({ color: "#ff2020", toneMapped: false }),
    };
  }, [ghost, look]);
  const flameMat = useMemo(
    () => new THREE.ShaderMaterial({ ...flameShader, uniforms: THREE.UniformsUtils.clone(flameShader.uniforms), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false }), [],
  );

  const root = useRef<THREE.Group>(null);
  const chassis = useRef<THREE.Group>(null);
  const hubs = useRef<(THREE.Group | null)[]>([]);
  const wheels = useRef<(THREE.Mesh | null)[]>([]);
  const flame = useRef<THREE.Group>(null);
  const pose = useRef(restPose());
  const spin = useRef(0);
  const under = useRef<THREE.MeshBasicMaterial>(null);
  useImperativeHandle(ref, () => ({ group: root.current!, pose: pose.current }), []);

  useFrame(({ clock }, dt) => {
    const p = pose.current;
    spin.current = (spin.current + (p.speed / WHEEL_R) * Math.min(dt, 0.05)) % (Math.PI * 2);
    hubs.current.forEach((h) => h && (h.rotation.y = p.steer * 0.32));
    wheels.current.forEach((w) => w && (w.rotation.x = spin.current));
    if (chassis.current) {
      const k = 1 - Math.exp(-dt * 10);
      chassis.current.rotation.z += (p.roll - chassis.current.rotation.z) * k;
      chassis.current.rotation.x += (p.pitch - chassis.current.rotation.x) * k;
    }
    if (ghost) return;
    const u = flameMat.uniforms;
    u.uTime!.value = clock.elapsedTime;
    u.uPower!.value += ((p.nitro ? 1 : 0) - u.uPower!.value) * (1 - Math.exp(-dt * 14));
    if (flame.current) {
      const pw = u.uPower!.value as number;
      flame.current.visible = pw > 0.02;
      flame.current.scale.set(1 + pw * 0.4, 1 + pw * 0.4, 0.4 + pw * (1.5 + Math.sin(clock.elapsedTime * 71) * 0.16));
    }
    (mats.tail as THREE.MeshBasicMaterial).color.setRGB(p.brake ? 7 : 1.1, 0.06, 0.08);
    if (under.current) under.current.opacity = p.nitro ? 0.6 : 0.16;
  });

  return (
    <group ref={root}>
      <group ref={chassis}>
        <mesh geometry={geo.paint} material={mats.paint} castShadow={!ghost} />
        <mesh geometry={geo.carbon} material={mats.carbon} castShadow={!ghost} />
        <mesh geometry={geo.glow} material={mats.glow} />
        {!hideDriver && <mesh geometry={geo.helmet} material={mats.paint} />}
        {!ghost && <mesh geometry={geo.tail} material={mats.tail} />}
        {!ghost && (
          <group ref={flame} position={[0, 0.55, -2.32]} visible={false}>
            <mesh geometry={parts.flame} material={flameMat} />
          </group>
        )}
      </group>
      {([[0.86, FRONT_Z], [-0.86, FRONT_Z], [0.83, REAR_Z], [-0.83, REAR_Z]] as const).map(([x, z], i) => (
        <group key={i} position={[x, WHEEL_R, z]} ref={(el) => void (i < 2 && (hubs.current[i] = el))}>
          <mesh ref={(el) => void (wheels.current[i] = el)} geometry={i < 2 ? parts.front : parts.rear} material={mats.tyre} castShadow={!ghost} />
        </group>
      ))}
      {!ghost && (
        <>
          <mesh rotation-x={-Math.PI / 2} position={[0, 0.025, 0]} renderOrder={1} layers={1}>
            <planeGeometry args={[3, 6.4]} />
            <meshBasicMaterial alphaMap={parts.shadow} color="#05030a" transparent opacity={0.62} depthWrite={false} />
          </mesh>
          <mesh rotation-x={-Math.PI / 2} position={[0, 0.032, -0.3]} renderOrder={2} layers={1}>
            <planeGeometry args={[3.6, 6.4]} />
            <meshBasicMaterial ref={under} alphaMap={parts.shadow} color={look.glow} transparent opacity={0.16} depthWrite={false} blending={THREE.AdditiveBlending} />
          </mesh>
        </>
      )}
    </group>
  );
});
