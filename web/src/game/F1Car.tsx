"use client";
import { forwardRef, useImperativeHandle, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { CARS, type CarId, type CarSpec, type Livery, createRide, stepRide, type Ride } from "@apex/shared";
import { U } from "./atmosphere";
import { carMaterials } from "./carMaterials";
import { contactMaterial, print, quad, type Print } from "./world/contact";
import { aerofoil, box, canvasTexture, deck, loft, merge, plate, rod, tinted, type Blade, type Section } from "./geo";

/** Written every frame by whoever drives the car. */
export interface CarPose {
  steer: number;
  speed: number;
  nitro: boolean;
  brake: boolean;
  /** radians */
  roll: number;
  pitch: number;
  /** set by F1Car when it stands on the road: what the bumps are doing to it */
  ride: Ride;
}
export const restPose = (): CarPose => ({ steer: 0, speed: 0, nitro: false, brake: false, roll: 0, pitch: 0, ride: createRide() });

/*
 * Metres, from the 2022-25 rules: 2.0 wide, 3.6 wheelbase, 0.72 tyres (0.305 front, 0.405 rear),
 * rear wing top about 1.0 above the road, roll hoop just over it.
 */
const WHEEL_R = 0.36;
const FRONT_Z = 1.8;
const REAR_Z = -1.8;
const FRONT_X = 0.8475;
const REAR_X = 0.7975;
const EXHAUST: [number, number, number] = [0, 0.54, -2.26];

const CARBON = "#2b2d34";
const FLOOR = "#1f2127";
const METAL = "#777b84";
const DARK = "#060608";
const TYRE = "#202024";
const RIM = "#2b2d34";

const mirror = (f: (s: 1 | -1) => THREE.BufferGeometry[]) => [...f(1), ...f(-1)];
/** Left half of a wing, centre first, turned into a full span. */
const span = (left: Blade[]): Blade[] => [...left.slice(1).reverse().map((b) => ({ ...b, x: -b.x, roll: -(b.roll ?? 0) })), ...left];

/** Base colours only: body and accent from the livery. carMaterials lays graphics and grain on top. */
function buildBody(spec: CarSpec, l: Livery) {
  const { nose, pods, fin, wing } = spec.shape;
  const tip = 1.76 + 1.18 * nose;

  // ---- Tub, nose, engine cover, sidepods
  const tub: Section[] = [
    { z: 1.78, y: 0.47, w: 0.165, h: 0.125, n: 3.6 },
    { z: 1.2, y: 0.475, w: 0.2, h: 0.16, n: 3.8 },
    { z: 0.7, y: 0.43, w: 0.26, h: 0.23, n: 3.8 },
    { z: 0.25, y: 0.385, w: 0.335, h: 0.29, n: 3.8 },
    { z: -0.3, y: 0.385, w: 0.38, h: 0.31, n: 3.6 },
    { z: -0.9, y: 0.37, w: 0.34, h: 0.3, n: 3 },
    { z: -1.5, y: 0.35, w: 0.2, h: 0.25, n: 2.6 },
    { z: -2.0, y: 0.4, w: 0.105, h: 0.13, n: 2.4 },
  ];
  const noseCone: Section[] = [
    { z: tip, y: 0.215, w: 0.085, h: 0.03, n: 2.6 },
    { z: tip - 0.12, y: 0.235, w: 0.115, h: 0.055, n: 2.8 },
    { z: tip - 0.5, y: 0.32, w: 0.135, h: 0.085, n: 3 },
    { z: 1.78, y: 0.47, w: 0.166, h: 0.126, n: 3.6 },
  ];
  const cover: Section[] = [
    { z: -0.28, y: 0.92, w: 0.115, h: 0.12, n: 2.7 },
    { z: -0.46, y: 0.87, w: 0.135, h: 0.18, n: 2.5 },
    { z: -0.9, y: 0.77, w: 0.165, h: 0.255, n: 2.2 },
    { z: -1.4, y: 0.69, w: 0.14, h: 0.285, n: 2 },
    { z: -1.85, y: 0.6, w: 0.105, h: 0.22, n: 2 },
    { z: -2.18, y: 0.535, w: 0.082, h: 0.1, n: 2 },
  ];
  // Inlet high and wide, undercut below, then a long ramp down to the floor
  const pod = (s: number): Section[] => [
    { z: 0.62, x: s * 0.51, y: 0.52, w: 0.2 * pods, h: 0.105, n: 4 },
    { z: 0.45, x: s * 0.53, y: 0.5, w: 0.24 * pods, h: 0.14, n: 3.6 },
    { z: 0, x: s * 0.52, y: 0.445, w: 0.26 * pods, h: 0.18, n: 3 },
    { z: -0.6, x: s * 0.46, y: 0.365, w: 0.26 * pods, h: 0.19, n: 2.6 },
    { z: -1.2, x: s * 0.33, y: 0.29, w: 0.21 * pods, h: 0.15, n: 2.4 },
    { z: -1.7, x: s * 0.16, y: 0.25, w: 0.1, h: 0.09, n: 2.2 },
  ];

  // ---- Rear wing: the flap rolls over at the corners and becomes the endplates
  const low = wing === "blade" ? 0.05 : 0;
  const wingTop = 0.965;
  const wz = -2.1;
  const hw = 0.55;
  const flapWing = span([
    { x: 0, y: wingTop - 0.165, z: wz - 0.36, chord: 0.23, pitch: 0.82, t: 0.07 },
    { x: hw * 0.7, y: wingTop - 0.165, z: wz - 0.36, chord: 0.23, pitch: 0.82, t: 0.07 },
    { x: hw * 0.92, y: wingTop - 0.12, z: wz - 0.31, chord: 0.27, pitch: 0.5, roll: -0.3, t: 0.06 },
    { x: hw + 0.02, y: wingTop - 0.11, z: wz - 0.14, chord: 0.45, pitch: 0.12, roll: -1.15, t: 0.05 },
    { x: hw + 0.04, y: wingTop - 0.2, z: wz + 0.02, chord: 0.6, pitch: 0.02, roll: -1.55, t: 0.03 },
    { x: hw + 0.01, y: 0.62, z: wz + 0.02, chord: 0.6, pitch: 0, roll: -1.72, t: 0.03 },
    { x: hw - 0.07, y: 0.45, z: wz + 0.02, chord: 0.52, pitch: 0, roll: -1.95, t: 0.03 },
    { x: hw - 0.11, y: 0.33, z: wz + 0.06, chord: 0.38, pitch: 0, roll: -1.8, t: 0.03 },
  ]);
  const mainPlane = span([
    { x: 0, y: 0.69 + low, z: wz - 0.03, chord: 0.36 - low, pitch: 0.24, t: 0.12 },
    { x: hw * 0.4, y: 0.71 + low, z: wz - 0.03, chord: 0.36 - low, pitch: 0.24, t: 0.12 },
    { x: hw * 0.8, y: 0.765 + low * 0.6, z: wz - 0.05, chord: 0.34, pitch: 0.2, t: 0.11 },
    { x: hw + 0.035, y: 0.79, z: wz - 0.08, chord: 0.31, pitch: 0.18, t: 0.09 },
  ]);
  const beam = (y: number, z: number, chord: number, pitch: number) => span([
    { x: 0, y: y - 0.03, z, chord, pitch }, { x: 0.2, y, z, chord, pitch }, { x: hw - 0.07, y: y + 0.01, z, chord, pitch },
  ]);

  // ---- Front wing: four elements that lift off the nose and wash out to the endplates
  const fw = (k: number) => {
    const back = 0.02 + k * 0.155;
    return span([
      { x: 0, y: 0.135 + k * 0.03, z: tip + 0.03 - back, chord: 0.2, pitch: 0.06 + k * 0.05 },
      { x: 0.2, y: 0.13 + k * 0.045, z: tip + 0.02 - back, chord: 0.2, pitch: 0.08 + k * 0.11 },
      { x: 0.5, y: 0.105 + k * 0.055, z: tip - 0.06 - back, chord: 0.185, pitch: 0.08 + k * 0.15 },
      { x: 0.8, y: 0.1 + k * 0.04, z: tip - 0.16 - back * 0.95, chord: 0.165, pitch: 0.06 + k * 0.1 },
      { x: 0.955, y: 0.1 + k * 0.032, z: tip - 0.22 - back * 0.9, chord: 0.15, pitch: 0.05 + k * 0.07 },
    ]);
  };

  const paint = [
    loft(tub, l.body, 40, 10),
    loft(cover, l.body, 32, 12),
    loft(noseCone, l.accent, 32, 10),
    ...mirror((s) => [
      loft(pod(s), l.body, 40, 12),
      // mirrors
      tinted(new THREE.SphereGeometry(1, 16, 10).scale(0.11, 0.046, 0.055).translate(s * 0.62, 0.77, 0.56), l.accent),
      // front wing endplates, swept out at the back
      plate([[tip - 0.2, 0.075], [tip - 0.17, 0.13], [tip - 0.4, 0.38], [tip - 0.72, 0.41], [tip - 0.76, 0.09]], s * 0.985, 0.018, l.body),
    ]),
    aerofoil(flapWing, l.accent, 8),
    aerofoil(mainPlane, l.body, 6),
    aerofoil(fw(1), l.body), aerofoil(fw(2), l.accent), aerofoil(fw(3), l.accent),
  ];
  if (fin) paint.push(plate([[-0.62, 0.98], [-0.95, 1.01], [-1.85, 0.97], [-1.98, 0.66], [-1.2, 0.8]], 0, 0.014, l.accent));

  // ---- Floor, diffuser, running gear
  const c = CARBON;
  const armF = (s: number, y: number, y2: number) => [
    rod([s * 0.17, y, 1.52], [s * 0.7, y2, FRONT_Z], 0.013, 0.013, c), rod([s * 0.15, y, 2.02], [s * 0.7, y2, FRONT_Z], 0.013, 0.013, c),
  ];
  const armR = (s: number, y: number, y2: number) => [
    rod([s * 0.2, y, -1.35], [s * 0.62, y2, REAR_Z], 0.015, 0.015, c), rod([s * 0.09, y, -2.02], [s * 0.62, y2, REAR_Z], 0.015, 0.015, c),
  ];
  const carbon = [
    // floor: full width between the axles, cut in ahead of the rear tyres
    deck([[0.3, 1.3], [0.66, 1.12], [0.79, 0.75], [0.8, -1.0], [0.72, -1.28], [0.54, -1.42], [0.53, -1.62], [-0.53, -1.62], [-0.54, -1.42], [-0.72, -1.28], [-0.8, -1.0], [-0.79, 0.75], [-0.66, 1.12], [-0.3, 1.3]], 0.065, 0.028, FLOOR),
    // diffuser roof, side walls and strakes
    plate([[-1.4, 0.065], [-1.62, 0.1], [-1.85, 0.19], [-2.08, 0.305], [-2.2, 0.345], [-2.2, 0.365], [-2.06, 0.33], [-1.84, 0.215], [-1.6, 0.125], [-1.4, 0.09]], 0, 1.06, FLOOR),
    ...[-0.53, -0.36, -0.18, 0.18, 0.36, 0.53].map((x) => plate([[-1.5, 0.06], [-1.95, Math.abs(x) > 0.5 ? 0.07 : 0.11], [-2.17, Math.abs(x) > 0.5 ? 0.12 : 0.21], [-2.19, 0.35], [-2.0, 0.27], [-1.7, 0.13]], x, 0.012, c)),
    // front wing mainplane
    aerofoil(fw(0), c),
    // beam wing
    aerofoil(beam(0.47, wz - 0.06, wing === "twin" ? 0.22 : 0.18, 0.22), c), aerofoil(beam(0.55, wz - 0.2, wing === "twin" ? 0.2 : 0.15, 0.5), c),
    // gearbox and rear crash structure: the car's bumper
    loft([{ z: -1.7, y: 0.36, w: 0.14, h: 0.13, n: 3 }, { z: -2.1, y: 0.36, w: 0.085, h: 0.085, n: 3 }, { z: -2.44, y: 0.335, w: 0.058, h: 0.09, n: 3.6 }], METAL, 20, 5),
    // halo
    tinted(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.3, 0.72, -0.42), new THREE.Vector3(0.315, 0.86, -0.2), new THREE.Vector3(0.27, 0.905, 0.2),
      new THREE.Vector3(0.12, 0.915, 0.5), new THREE.Vector3(0, 0.915, 0.55), new THREE.Vector3(-0.12, 0.915, 0.5),
      new THREE.Vector3(-0.27, 0.905, 0.2), new THREE.Vector3(-0.315, 0.86, -0.2), new THREE.Vector3(-0.3, 0.72, -0.42),
    ]), 48, 0.028, 10), c),
    rod([0, 0.905, 0.54], [0, 0.63, 0.78], 0.018, 0.03, c, 10),
    // cockpit opening, headrest, airbox mouth, camera pod
    tinted(new THREE.SphereGeometry(1, 24, 10).scale(0.235, 0.04, 0.4).translate(0, 0.675, 0.12), DARK),
    loft([{ z: -0.18, y: 0.7, w: 0.2, h: 0.09, n: 3 }, { z: -0.42, y: 0.74, w: 0.19, h: 0.12, n: 3 }], c, 20, 3),
    tinted(new THREE.SphereGeometry(1, 20, 10).scale(0.088, 0.088, 0.02).translate(0, 0.925, -0.275), DARK),
    box(0.03, 0.1, 0.08, 0, 1.06, -0.5, c), box(0.23, 0.035, 0.09, 0, 1.115, -0.49, METAL),
    // exhaust
    tinted(new THREE.CylinderGeometry(0.062, 0.066, 0.2, 20, 1, true).rotateX(Math.PI / 2).translate(0, EXHAUST[1], EXHAUST[2] + 0.04), METAL),
    tinted(new THREE.CylinderGeometry(0.052, 0.05, 0.02, 20).rotateX(Math.PI / 2).translate(0, EXHAUST[1], EXHAUST[2] - 0.02), DARK),
    ...mirror((s) => [
      // cooling outlets either side of the tail
      tinted(new THREE.CylinderGeometry(0.062, 0.085, 0.42, 18).rotateX(-Math.PI / 2).translate(s * 0.125, 0.55, -1.95), c),
      tinted(new THREE.CylinderGeometry(0.052, 0.052, 0.012, 18).rotateX(Math.PI / 2).translate(s * 0.125, 0.55, -2.162), DARK),
      // pod inlets, mirror stalks, floor fences and edge wing
      box(0.34 * pods, 0.14, 0.02, s * 0.51, 0.525, 0.622, DARK),
      rod([s * 0.24, 0.62, 0.52], [s * 0.56, 0.755, 0.56], 0.008, 0.008, c),
      plate([[1.28, 0.07], [1.2, 0.22], [0.7, 0.2], [0.5, 0.07]], s * 0.5, 0.012, c), plate([[1.12, 0.07], [1.05, 0.2], [0.7, 0.17], [0.55, 0.07]], s * 0.64, 0.012, c),
      box(0.05, 0.012, 1.35, s * 0.8, 0.115, -0.35, c),
      // suspension
      ...armF(s, 0.55, 0.47), ...armF(s, 0.38, 0.24), rod([s * 0.16, 0.56, 1.66], [s * 0.68, 0.27, FRONT_Z], 0.012, 0.012, c),
      ...armR(s, 0.5, 0.48), ...armR(s, 0.27, 0.24),
      rod([s * 0.12, WHEEL_R, REAR_Z], [s * 0.62, WHEEL_R, REAR_Z], 0.026, 0.026, c, 10),
      // brake drums with stacked rear winglets
      tinted(new THREE.CylinderGeometry(0.2, 0.2, 0.1, 24).rotateZ(Math.PI / 2).translate(s * 0.585, WHEEL_R, REAR_Z), c),
      tinted(new THREE.CylinderGeometry(0.19, 0.19, 0.08, 24).rotateZ(Math.PI / 2).translate(s * 0.69, WHEEL_R, FRONT_Z), c),
      ...[0.2, 0.3, 0.4, 0.5].map((y) => box(0.1, 0.01, 0.2, s * 0.53, y, REAR_Z - 0.1, c, 0, 0.25)),
      // wing supports straddle the exhaust
      wing === "swan"
        ? tinted(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(s * 0.1, 0.5, -1.92), new THREE.Vector3(s * 0.1, 0.85, -1.98), new THREE.Vector3(s * 0.1, 0.92, -2.16), new THREE.Vector3(s * 0.1, 0.8, -2.32)]), 20, 0.013, 8), c)
        : plate([[-1.98, 0.42], [-2.16, 0.76], [-2.32, 0.77], [-2.16, 0.42]], s * 0.1, 0.014, c),
    ]),
  ];

  const helmet = merge([
    tinted(new THREE.SphereGeometry(0.135, 24, 18).scale(0.95, 1.05, 1.12).translate(0, 0.785, -0.06), "#f1ede4"),
    tinted(new THREE.SphereGeometry(0.139, 22, 10, Math.PI * 0.12, Math.PI * 0.76, Math.PI * 0.36, Math.PI * 0.2).scale(0.95, 1.05, 1.12).translate(0, 0.785, -0.058), "#0a0c14"),
  ]);
  // Lamps: the rain light on the crash structure and a strip on each endplate
  const tail = merge([
    box(0.085, 0.155, 0.02, 0, 0.335, -2.448),
    ...mirror((s) => [box(0.018, 0.13, 0.016, s * (hw + 0.024), 0.69, wz - 0.584, "#ffffff", 0, 0, s * -0.2)]),
  ]);
  return { paint: merge(paint), carbon: merge(carbon), helmet, tail };
}

function buildWheel(width: number) {
  const w = width / 2;
  const r = WHEEL_R;
  const outline: [number, number][] = [[0.236, -w + 0.012], [0.262, -w], [r - 0.045, -w - 0.004], [r - 0.018, -w + 0.012], [r - 0.004, -w + 0.04], [r, -w + 0.085]];
  const tyre = new THREE.LatheGeometry([...outline, ...outline.map(([a, b]): [number, number] => [a, -b]).reverse()].map(([x, y]) => new THREE.Vector2(x, y)), 48).rotateZ(Math.PI / 2);
  const parts = [tinted(tyre, TYRE)];
  for (const s of [1, -1]) {
    // rim lip, dished cover, spokes and nut
    parts.push(tinted(new THREE.TorusGeometry(0.236, 0.009, 8, 40).rotateY(Math.PI / 2).translate(s * (w - 0.01), 0, 0), METAL));
    parts.push(tinted(new THREE.CylinderGeometry(s > 0 ? 0.234 : 0.21, s > 0 ? 0.21 : 0.234, 0.03, 36).rotateZ(-Math.PI / 2).translate(s * (w - 0.04), 0, 0), RIM));
    for (let i = 0; i < 10; i++) parts.push(tinted(new THREE.BoxGeometry(0.014, 0.165, 0.018).translate(0, 0.13, 0).rotateX((i / 10) * Math.PI * 2).translate(s * (w - 0.026), 0, 0), METAL));
    parts.push(tinted(new THREE.CylinderGeometry(0.036, 0.042, 0.035, 12).rotateZ(Math.PI / 2).translate(s * (w - 0.02), 0, 0), "#b9342b"));
  }
  return merge(parts);
}

/** The deflector arched over each front tyre. It steers with the hub but does not spin. */
function buildArch() {
  const at = (r: number, a: number) => new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r);
  const steps = Array.from({ length: 17 }, (_, i) => 0.7 + (i / 16) * 1.55);
  const band = new THREE.Shape([...steps.map((a) => at(0.425, a)), ...steps.map((a) => at(0.405, a)).reverse()]);
  const side = new THREE.Shape([...steps.map((a) => at(0.425, a)), at(0.2, 1.9), at(0.2, 1.1)]);
  const solid = (shape: THREE.Shape, depth: number) => tinted(new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false }).rotateY(Math.PI / 2), CARBON);
  return merge([solid(band, 0.1), solid(side, 0.012)]);
}

let shared: { arch: THREE.BufferGeometry; front: THREE.BufferGeometry; rear: THREE.BufferGeometry; flame: THREE.BufferGeometry; shadow: THREE.Texture } | null = null;
function sharedParts() {
  shared ??= {
    arch: buildArch(),
    front: buildWheel(0.305),
    rear: buildWheel(0.405),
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

/** The dark patch every car sits on, worked out from its own floor, wings and tyres. One shape serves all four. */
let under_: { p: Print; mat: THREE.Material; quad: THREE.BufferGeometry } | null = null;
function groundPrint(body: ReturnType<typeof buildBody>) {
  if (under_) return under_;
  const { front, rear } = sharedParts();
  const wheels = ([[front, FRONT_X, FRONT_Z], [front, -FRONT_X, FRONT_Z], [rear, REAR_X, REAR_Z], [rear, -REAR_X, REAR_Z]] as const).map(([g, x, z]) => g.clone().translate(x, WHEEL_R, z));
  const p = print("f1", body.paint, body.carbon, ...wheels);
  return (under_ = { p, mat: contactMaterial(p), quad: quad() });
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

/** rival: someone you race against. Keeps its rear light and underglow on when everything else is dark, so it can be seen. */
export const F1Car = forwardRef<CarHandle, { carId: CarId; livery: number; ghost?: boolean; hideDriver?: boolean; onRoad?: boolean; rival?: boolean }>(function F1Car(
  { carId, livery, ghost = false, hideDriver = false, onRoad = false, rival = false }, ref,
) {
  const spec = CARS[carId];
  const look = spec.liveries[livery] ?? spec.liveries[0];
  const geo = useMemo(() => bodyFor(spec, livery), [spec, livery]);
  const parts = useMemo(sharedParts, []);
  const ground = useMemo(() => groundPrint(geo), [geo]);
  const mats = useMemo(() => {
    if (ghost) {
      const g = new THREE.MeshBasicMaterial({ color: "#9fe8ff", transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending });
      return { paint: g, carbon: g, tyre: g, tail: g };
    }
    return carMaterials(spec, look);
  }, [ghost, spec, look]);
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
  const lean = useRef({ roll: 0, pitch: 0 });
  const shade = useRef<THREE.Group>(null);
  const under = useRef<THREE.MeshBasicMaterial>(null);
  useImperativeHandle(ref, () => ({ group: root.current!, pose: pose.current }), []);

  useFrame(({ clock }, dt) => {
    const p = pose.current;
    spin.current = (spin.current + (p.speed / WHEEL_R) * Math.min(dt, 0.05)) % (Math.PI * 2);
    const ride = p.ride;
    if (onRoad && root.current) stepRide(ride, root.current.position.x, root.current.position.z, root.current.rotation.y, Math.min(dt, 0.1));
    hubs.current.forEach((h, i) => {
      if (!h) return;
      h.position.y = WHEEL_R + ride.wheel[i]!;
      if (i < 2) h.rotation.y = p.steer * 0.32;
    });
    if (shade.current) shade.current.position.y = Math.max(-0.02, ride.heave);
    wheels.current.forEach((w) => w && (w.rotation.x = spin.current));
    if (chassis.current) {
      const k = 1 - Math.exp(-dt * 10);
      lean.current.roll += (p.roll - lean.current.roll) * k;
      lean.current.pitch += (p.pitch - lean.current.pitch) * k;
      chassis.current.rotation.set(lean.current.pitch + ride.pitch, 0, lean.current.roll + ride.roll);
      chassis.current.position.y = ride.heave;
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
    (mats.tail as THREE.MeshBasicMaterial).color.setRGB(p.brake ? 7 : 1.1, 0.06, 0.08).multiplyScalar(U.uPower.value || (rival ? 1 : p.brake ? 0.15 : 0.03));
    if (under.current) under.current.opacity = p.nitro ? 0.6 : rival ? 0.16 + 0.5 * (1 - U.uPower.value) : 0.16 * U.uPower.value;
  });

  return (
    <group ref={root}>
      <group ref={chassis}>
        <mesh geometry={geo.paint} material={mats.paint} castShadow={!ghost} />
        <mesh geometry={geo.carbon} material={mats.carbon} castShadow={!ghost} />
        {!hideDriver && <mesh geometry={geo.helmet} material={mats.paint} />}
        {!ghost && <mesh geometry={geo.tail} material={mats.tail} />}
        {!ghost && (
          <group ref={flame} position={EXHAUST} visible={false}>
            <mesh geometry={parts.flame} material={flameMat} />
          </group>
        )}
      </group>
      {([[FRONT_X, FRONT_Z], [-FRONT_X, FRONT_Z], [REAR_X, REAR_Z], [-REAR_X, REAR_Z]] as const).map(([x, z], i) => (
        <group key={i} position={[x, WHEEL_R, z]} ref={(el) => void (hubs.current[i] = el)}>
          <mesh ref={(el) => void (wheels.current[i] = el)} geometry={i < 2 ? parts.front : parts.rear} material={mats.tyre} castShadow={!ghost} />
          {i < 2 && <mesh geometry={parts.arch} material={mats.carbon} position-x={-Math.sign(x) * 0.172} scale-x={Math.sign(x)} />}
        </group>
      ))}
      {!ghost && (
        <group ref={shade}>
          <mesh geometry={ground.quad} material={ground.mat} position={[ground.p.x, 0.012, ground.p.z]} scale={[ground.p.w, 1, ground.p.l]} renderOrder={1} layers={1} />
          <mesh rotation-x={-Math.PI / 2} position={[0, 0.032, -0.3]} renderOrder={2} layers={1}>
            <planeGeometry args={[3.6, 6.4]} />
            <meshBasicMaterial ref={under} alphaMap={parts.shadow} color={look.glow} transparent opacity={0.16} depthWrite={false} blending={THREE.AdditiveBlending} />
          </mesh>
        </group>
      )}
    </group>
  );
});
