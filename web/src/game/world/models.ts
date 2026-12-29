import * as THREE from "three";
import { box, loft, merge, plate, rng, rod, tinted, type Paint } from "../geo";
import type { PropKind, VehicleKind } from "./street";

/**
 * Low-poly street life. Every kind is one geometry for one InstancedMesh. The street material
 * reads each part's nature from its uv: x = takes the instance's colour, y = finish.
 * Vehicles and stalls face +z; the ground is y = 0.
 */
export const FINISH = { paint: 0, matte: 1, rubber: 2, glass: 3, metal: 4, lamp: 5 } as const;
type Finish = keyof typeof FINISH;

const as = (g: THREE.BufferGeometry, finish: Finish, tint = 0) => {
  const uv = g.getAttribute("uv") as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, tint, FINISH[finish] / 5);
  return g;
};
const W = "#ffffff";
type V3 = [number, number, number];
const b = (size: V3, at: V3, paint: Paint, finish: Finish = "matte", tint = 0, turn: V3 = [0, 0, 0]) => as(box(...size, ...at, paint, turn[1], turn[0], turn[2]), finish, tint);
const r = (from: V3, to: V3, rad: number, paint: Paint, finish: Finish = "metal", seg = 5, rad2 = rad) => as(rod(from, to, rad, rad2, paint, seg), finish);
const ball = (at: V3, rad: number | V3, paint: Paint, finish: Finish = "matte", tint = 0, seg = 6) => {
  const s = typeof rad === "number" ? ([rad, rad, rad] as V3) : rad;
  return as(tinted(new THREE.SphereGeometry(1, seg, Math.max(4, seg - 2)).scale(...s).translate(...at), paint), finish, tint);
};
const side = (outline: [number, number][], w: number, paint: Paint, finish: Finish, tint = 0, x = 0) => as(plate(outline, x, w, paint), finish, tint);
const wheel = (x: number, z: number, rad: number, w: number, hub = "#8d9096") => [
  as(tinted(new THREE.CylinderGeometry(rad, rad, w, 12).rotateZ(Math.PI / 2).translate(x, rad, z), "#15151a"), "rubber"),
  as(tinted(new THREE.CylinderGeometry(rad * 0.55, rad * 0.55, w + 0.02, 8).rotateZ(Math.PI / 2).translate(x, rad, z), hub), "metal"),
];
const four = (x: number, z0: number, z1: number, rad: number, w: number) => [x, -x].flatMap((s) => [...wheel(s, z0, rad, w), ...wheel(s, z1, rad, w)]);
const lamps = (x: number, y: number, z: number, back: number, size = 0.17) => [x, -x].flatMap((s) => [b([size, size, 0.06], [s, y, z], "#fff0cc", "lamp"), b([size * 0.8, size * 0.8, 0.05], [s, y + 0.06, back], "#d01414", "lamp")]);
const plateNo = (y: number, z: number) => b([0.44, 0.12, 0.03], [0, y, z], "#f2c417");

function saloon(taxi: boolean) {
  const body = taxi ? "#17161b" : W;
  const roof = taxi ? "#f2b41b" : W;
  const t = taxi ? 0 : 1;
  return merge([
    side([[2.12, 0.34], [2.14, 0.66], [2.02, 0.8], [0.98, 0.9], [-1.34, 0.92], [-2.1, 0.86], [-2.14, 0.4], [-2, 0.26], [2, 0.26]], 1.6, body, "paint", t),
    // Glasshouse, then roof and pillars round it
    side([[0.98, 0.9], [0.4, 1.36], [-0.92, 1.38], [-1.42, 0.92]], 1.36, "#10161b", "glass"),
    side([[0.42, 1.35], [0.34, 1.42], [-0.86, 1.44], [-0.96, 1.37]], 1.42, roof, "paint", t),
    ...[0.69, -0.69].flatMap((x) => [
      as(rod([x, 0.9, 0.98], [x, 1.38, 0.4], 0.035, 0.035, roof, 4), "paint", t), as(rod([x, 0.9, -0.2], [x, 1.4, -0.22], 0.035, 0.035, roof, 4), "paint", t), as(rod([x, 0.9, -1.4], [x, 1.4, -0.92], 0.05, 0.05, roof, 4), "paint", t),
      b([0.02, 0.03, 3.9], [x * 1.17, 0.66, 0], "#c9ccd0", "metal"), b([0.03, 0.04, 0.16], [x * 1.18, 0.78, 0.2], "#c9ccd0", "metal"),
    ]),
    ...four(0.72, 1.3, -1.28, 0.31, 0.18), ...lamps(0.62, 0.62, 2.14, -2.13),
    b([1.66, 0.1, 0.1], [0, 0.42, 2.16], "#c4c7cc", "metal"), b([1.66, 0.1, 0.1], [0, 0.42, -2.16], "#c4c7cc", "metal"), b([0.86, 0.16, 0.05], [0, 0.63, 2.13], "#5b5e64", "metal"),
    plateNo(0.52, -2.17), plateNo(0.36, 2.2),
    ...(taxi ? [b([0.52, 0.16, 0.2], [0, 1.52, -0.1], "#ffe9a8", "lamp"), ...[-0.5, 0.5].map((x) => r([x, 1.5, -0.82], [x, 1.5, 0.2], 0.018, "#b9bcc2")), ...[-0.8, -0.45].map((z) => r([-0.56, 1.5, z], [0.56, 1.5, z], 0.018, "#b9bcc2"))] : []),
  ]);
}

const hatch = () => merge([
  side([[1.7, 0.34], [1.74, 0.62], [1.6, 0.78], [0.86, 0.9], [-1.6, 0.94], [-1.74, 0.6], [-1.7, 0.3], [1.6, 0.26]], 1.46, W, "paint", 1),
  side([[0.88, 0.89], [0.34, 1.36], [-1.24, 1.38], [-1.62, 0.93]], 1.26, "#10161b", "glass"),
  side([[0.36, 1.35], [0.28, 1.42], [-1.2, 1.45], [-1.32, 1.36]], 1.32, W, "paint", 1),
  ...[0.63, -0.63].flatMap((x) => [as(rod([x, 0.89, 0.88], [x, 1.38, 0.34], 0.035, 0.035, W, 4), "paint", 1), as(rod([x, 0.9, -0.32], [x, 1.4, -0.34], 0.04, 0.04, W, 4), "paint", 1), as(rod([x, 0.92, -1.6], [x, 1.4, -1.26], 0.07, 0.07, W, 4), "paint", 1), b([0.03, 0.12, 0.16], [x * 1.22, 0.98, 0.62], "#1b1c20")]),
  ...four(0.65, 1.12, -1.14, 0.28, 0.16), ...lamps(0.55, 0.62, 1.74, -1.74),
  b([1.5, 0.16, 0.1], [0, 0.4, 1.75], "#2a2b30"), b([1.5, 0.16, 0.1], [0, 0.4, -1.75], "#2a2b30"), plateNo(0.6, -1.76), plateNo(0.4, 1.82),
]);

/** Black and yellow three-wheeler */
const auto = () => merge([
  side([[1.2, 0.42], [1.3, 0.86], [1.02, 0.98], [0.72, 0.46], [0.1, 0.4], [-0.2, 0.42], [-0.3, 0.86], [-1.26, 0.9], [-1.34, 0.4], [-1.2, 0.26], [0.9, 0.26]], 1.26, "#141418", "paint"),
  // Hood: yellow canvas roof wrapping down behind the bench
  side([[0.88, 1.6], [0.7, 1.7], [-0.9, 1.72], [-1.2, 1.6], [-1.32, 0.9], [-1.2, 0.9], [-1.1, 1.52], [-0.86, 1.62], [0.8, 1.55]], 1.3, "#edb31c", "matte", 1),
  ...[0.63, -0.63].flatMap((x) => [r([x, 0.9, 1.08], [x * 0.94, 1.6, 0.84], 0.03, "#141418"), r([x, 0.8, -0.26], [x, 1.62, -0.24], 0.028, "#141418"), side([[-0.3, 0.86], [-0.4, 1.0], [-1.24, 1.06], [-1.26, 0.88]], 0.04, "#edb31c", "matte", 1, x)]),
  b([1.12, 0.56, 0.03], [0, 1.24, 1], "#1a2328", "glass", 0, [-0.32, 0, 0]),
  b([1.1, 0.16, 0.5], [0, 0.72, -0.9], "#5e1f1c"), b([1.1, 0.5, 0.12], [0, 1.02, -1.12], "#5e1f1c"), b([0.46, 0.14, 0.4], [0, 0.72, 0.12], "#2b2023"),
  // Driver in khaki
  ball([0, 1.08, 0.14], [0.2, 0.32, 0.15], "#a58d5c"), ball([0, 1.48, 0.18], 0.115, "#5e3d2a"), r([0.17, 1.2, 0.18], [0.2, 0.98, 0.62], 0.045, "#a58d5c", "matte"), r([-0.17, 1.2, 0.18], [-0.2, 0.98, 0.62], 0.045, "#a58d5c", "matte"), r([-0.28, 0.98, 0.66], [0.28, 0.98, 0.66], 0.02, "#222"),
  ...wheel(0, 1.06, 0.22, 0.12), ...wheel(0.58, -0.86, 0.22, 0.14), ...wheel(-0.58, -0.86, 0.22, 0.14),
  ball([0, 0.84, 1.3], [0.11, 0.11, 0.05], "#fff0cc", "lamp"), b([0.14, 0.09, 0.04], [0.5, 0.62, -1.34], "#d01414", "lamp"), b([0.14, 0.09, 0.04], [-0.5, 0.62, -1.34], "#d01414", "lamp"), plateNo(0.5, -1.35),
]);

/** Red single-decker */
function bus() {
  const parts = [
    b([2.5, 1.25, 10.3], [0, 1.02, 0], "#b3161c", "paint", 1), b([2.5, 0.5, 10.3], [0, 2.75, 0], "#b3161c", "paint", 1), b([2.4, 0.08, 9.9], [0, 3.04, 0], "#d9cfc4", "paint", 1),
    b([2.44, 0.88, 10.24], [0, 2.08, 0], "#12181d", "glass"), b([2.53, 0.14, 10.32], [0, 1.52, 0], "#efe6d6", "paint"),
    b([1.9, 0.3, 0.06], [0, 2.76, 5.16], "#ffb224", "lamp"), b([2.3, 1.2, 0.05], [0, 1.94, 5.15], "#141b21", "glass"),
    b([2.52, 0.26, 0.12], [0, 0.5, 5.18], "#26262b"), b([2.52, 0.26, 0.12], [0, 0.5, -5.18], "#26262b"),
    ...four(1.08, 3.1, -2.7, 0.48, 0.3), ...lamps(1, 0.82, 5.18, -5.18, 0.22), plateNo(0.82, 5.19), plateNo(0.72, -5.19),
    b([0.05, 1.9, 1], [-1.26, 1.45, 4.2], "#1c1216"), b([0.05, 1.9, 1], [-1.26, 1.45, -4], "#1c1216"),
    b([0.03, 0.62, 3.4], [1.262, 1.02, 0.2], "#f3c21c"), b([0.03, 0.62, 3.4], [-1.262, 1.02, 0.2], "#2b8f9c"),
  ];
  for (let z = -4.6; z <= 4.7; z += 1.16) for (const s of [1, -1]) parts.push(b([0.05, 0.9, 0.1], [s * 1.23, 2.08, z], "#b3161c", "paint", 1));
  return merge(parts);
}

/** Painted goods carrier with sacks under a tarpaulin */
function truck() {
  const parts = [
    side([[2.84, 0.5], [2.9, 1.25], [2.6, 1.42], [2.34, 2.2], [1.3, 2.26], [1.26, 0.5]], 1.96, W, "paint", 1), side([[2.66, 1.42], [2.42, 2.1], [2.4, 2.1], [2.62, 1.4]], 1.74, "#141b21", "glass"),
    ...[1, -1].map((s) => side([[2.42, 1.42], [2.22, 2.06], [1.5, 2.06], [1.5, 1.42]], 0.03, "#141b21", "glass", 0, s * 0.99)),
    b([1.7, 0.34, 0.3], [0, 2.42, 1.8], "#e9b91e"), b([1.4, 0.2, 0.02], [0, 2.42, 1.96], "#7a1620"),
    b([2, 0.2, 4], [0, 0.82, -0.86], "#4b3a2c"), ...[1, -1].map((s) => b([0.07, 0.86, 4], [s * 1, 1.34, -0.86], W, "paint", 1)), b([2, 0.86, 0.07], [0, 1.34, -2.84], W, "paint", 1), b([2, 0.86, 0.07], [0, 1.34, 1.12], W, "paint", 1),
    ...[1, -1].flatMap((s) => [b([0.02, 0.2, 3.8], [s * 1.045, 1.36, -0.86], "#f4d35a"), b([0.02, 0.07, 3.8], [s * 1.045, 1.66, -0.86], "#2f8f5b")]), b([1.8, 0.22, 0.02], [0, 1.4, -2.885], "#f4d35a"),
    as(loft([{ z: -2.7, y: 1.7, w: 0.9, h: 0.2 }, { z: -1.6, y: 1.86, w: 0.95, h: 0.44 }, { z: -0.4, y: 1.82, w: 0.93, h: 0.36 }, { z: 0.9, y: 1.76, w: 0.9, h: 0.26 }], "#8b8f86", 10, 1), "matte"),
    ...four(0.88, 2.06, -1.7, 0.4, 0.26), ...lamps(0.76, 0.84, 2.88, -2.89, 0.2), plateNo(0.72, 2.9), plateNo(0.72, -2.9), b([2.06, 0.16, 0.12], [0, 0.52, 2.9], "#d9d9dc", "metal"),
  ];
  return merge(parts);
}

const scooterParts = () => [
  side([[0.62, 0.3], [0.68, 0.62], [0.52, 0.98], [0.44, 0.98], [0.5, 0.4], [0.2, 0.26], [-0.3, 0.26], [-0.36, 0.66], [-0.86, 0.72], [-0.9, 0.5], [-0.6, 0.26], [0.2, 0.2]], 0.3, W, "paint", 1),
  b([0.28, 0.1, 0.74], [0, 0.76, -0.46], "#1c1b20"), ...wheel(0, 0.68, 0.22, 0.1), ...wheel(0, -0.6, 0.22, 0.1),
  r([-0.33, 1.02, 0.44], [0.33, 1.02, 0.44], 0.022, "#222327"), ball([0, 0.96, 0.52], [0.09, 0.08, 0.06], "#fff0cc", "lamp", 0, 5), b([0.12, 0.08, 0.04], [0, 0.6, -0.9], "#d01414", "lamp"),
  ...[1, -1].map((s) => r([s * 0.26, 1.02, 0.46], [s * 0.34, 1.2, 0.46], 0.012, "#a9acb1")), ...[1, -1].map((s) => b([0.1, 0.07, 0.02], [s * 0.32, 1.22, 0.46], "#222327")),
];
const motorbike = () => merge([
  ...wheel(0, 0.66, 0.31, 0.1), ...wheel(0, -0.64, 0.31, 0.12), ball([0, 0.86, 0.2], [0.15, 0.14, 0.27], W, "paint", 1), b([0.24, 0.1, 0.7], [0, 0.82, -0.38], "#1c1b20"), b([0.22, 0.34, 0.42], [0, 0.46, 0.04], "#5d6066", "metal"),
  r([0, 0.32, 0.66], [0, 0.98, 0.42], 0.045, "#a9acb1"), r([-0.36, 1.04, 0.38], [0.36, 1.04, 0.38], 0.02, "#222327"), r([0.15, 0.34, 0.1], [0.17, 0.42, -0.86], 0.045, "#b9bcc2"), r([0, 0.5, -0.1], [0, 0.72, -0.72], 0.05, "#222327"),
  ball([0, 0.92, 0.52], 0.09, "#fff0cc", "lamp", 0, 5), b([0.12, 0.08, 0.04], [0, 0.74, -0.8], "#d01414", "lamp"),
]);
/** Scooter with someone riding it */
const bike = () => merge([
  ...scooterParts(), ball([0, 1.16, -0.3], [0.21, 0.34, 0.15], W, "matte", 1), ball([0, 1.6, -0.24], [0.135, 0.15, 0.15], "#25262b", "paint"), b([0.18, 0.08, 0.03], [0, 1.6, -0.1], "#5a7480", "glass"),
  ...[1, -1].flatMap((s) => [r([s * 0.19, 1.34, -0.26], [s * 0.3, 1.06, 0.38], 0.05, "#7c5338", "matte"), r([s * 0.1, 0.86, -0.36], [s * 0.17, 0.8, 0.1], 0.08, "#2c3140", "matte"), r([s * 0.17, 0.8, 0.1], [s * 0.15, 0.36, 0.2], 0.06, "#2c3140", "matte")]),
]);

function person(woman: boolean) {
  const skin = woman ? "#7a5036" : "#6b4530";
  const parts = [ball([0, 1.6, 0], [0.095, 0.12, 0.105], skin), ball([0, 1.65, -0.025], [0.105, 0.105, 0.11], "#17120f"), as(rod([0, 1.42, 0], [0, 1.54, 0], 0.045, 0.045, skin, 5), "matte")];
  const g = (pts: [number, number][], sx: number, sz: number, paint: Paint, tint: number) => as(tinted(new THREE.LatheGeometry(pts.map(([rad, y]) => new THREE.Vector2(rad, y)), 8).scale(sx, 1, sz), paint), "matte", tint);
  if (woman) {
    parts.push(g([[0.24, 0.05], [0.21, 0.5], [0.17, 0.92], [0.13, 1.08], [0.17, 1.3], [0.12, 1.43], [0.03, 1.46]], 1, 0.72, W, 1));
    // The pallu over the shoulder
    parts.push(b([0.12, 0.7, 0.03], [0.1, 1.1, -0.13], "#f0d58a", "matte", 1, [0.05, 0, 0.12]), ball([0, 1.55, -0.11], 0.06, "#17120f"));
  } else {
    parts.push(g([[0.14, 0.84], [0.15, 1.05], [0.185, 1.32], [0.12, 1.43], [0.03, 1.46]], 1, 0.62, W, 1), ...[0.085, -0.085].map((x) => r([x * 1.15, 0.05, x * 0.9], [x * 0.9, 0.9, 0], 0.062, "#2b2d38", "matte", 6, 0.085)));
  }
  for (const s of [1, -1]) parts.push(r([s * 0.19, 1.36, 0], [s * 0.23, 0.86, s * 0.05], 0.042, skin, "matte"), as(rod([s * 0.175, 1.38, 0], [s * 0.21, 1.1, s * 0.02], 0.06, 0.055, W, 5), "matte", 1), b([0.09, 0.05, 0.24], [s * 0.09, 0.03, 0.04 + s * 0.05], "#241d1b"));
  return merge(parts);
}

const umbrella = (y: number, rad: number, x = 0, z = 0) => {
  const g = new THREE.ConeGeometry(rad, 0.5, 8, 1, true).translate(x, y, z).toNonIndexed();
  let i = 0;
  // Alternate gores in the instance's colour and white
  const cloth = tinted(g, () => new THREE.Color(Math.floor(i++ / 6) % 2 ? "#ffffff" : "#ffffff"));
  as(cloth, "matte", 1);
  const uv = cloth.getAttribute("uv") as THREE.BufferAttribute;
  for (let k = 0; k < uv.count; k++) uv.setX(k, Math.floor(k / 6) % 2);
  return [cloth, r([x, 0, z], [x, y + 0.24, z], 0.025, "#8d9096")];
};
const cart = (paint: Paint, tint: number) => [
  b([2, 0.1, 0.95], [0, 0.82, 0], "#8a6643"), b([2, 0.34, 0.05], [0, 0.66, 0.46], paint, "paint", tint), b([2, 0.34, 0.05], [0, 0.66, -0.46], paint, "paint", tint),
  ...[0.72, -0.72].flatMap((x) => [0.4, -0.4].flatMap((z) => [as(tinted(new THREE.TorusGeometry(0.27, 0.03, 4, 12).translate(x, 0.3, z), "#26262b"), "rubber"), b([0.5, 0.025, 0.02], [x, 0.3, z], "#8d9096", "metal"), b([0.025, 0.5, 0.02], [x, 0.3, z], "#8d9096", "metal")])),
  r([1, 0.84, 0.3], [1.2, 0.9, 0.3], 0.025, "#8a6643", "matte"), r([1, 0.84, -0.3], [1.2, 0.9, -0.3], 0.025, "#8a6643", "matte"),
];
const vendor = (x: number, z: number, shirt: string) => [ball([x, 1.2, z], [0.2, 0.3, 0.13], shirt), ball([x, 1.62, z], 0.115, "#5e3d2a"), ball([x, 1.67, z - 0.02], [0.12, 0.1, 0.12], "#17120f"), r([x + 0.09, 0, z], [x + 0.08, 0.92, z], 0.075, "#30313c", "matte"), r([x - 0.09, 0, z], [x - 0.08, 0.92, z], 0.075, "#30313c", "matte"), r([x + 0.2, 1.34, z], [x + 0.24, 0.98, z + 0.3], 0.045, "#5e3d2a", "matte"), r([x - 0.2, 1.34, z], [x - 0.24, 0.98, z + 0.3], 0.045, "#5e3d2a", "matte")];
const heap = (x: number, z: number, paint: string, rad: number, rows: number) => {
  const out: THREE.BufferGeometry[] = [];
  for (let l = 0; l < rows; l++) for (let i = 0; i < rows - l; i++) for (let j = 0; j < rows - l; j++) out.push(as(tinted(new THREE.IcosahedronGeometry(rad, 0).rotateY(i + j).translate(x + (i - (rows - l - 1) / 2) * rad * 1.9, 0.88 + rad + l * rad * 1.45, z + (j - (rows - l - 1) / 2) * rad * 1.9), paint), "matte"));
  return out;
};

const PROPS: Partial<Record<PropKind, () => THREE.BufferGeometry>> = {
  chai: () => merge([
    b([1.9, 0.95, 0.7], [0, 0.48, 0.2], W, "paint", 1), b([2.02, 0.06, 0.84], [0, 0.98, 0.2], "#b9bcc2", "metal"), ...[0.95, -0.95].flatMap((x) => [r([x, 0, 0.6], [x, 2.3, 0.6], 0.03, "#7b5c3e", "matte"), r([x, 0, -0.75], [x, 2.05, -0.75], 0.03, "#7b5c3e", "matte")]),
    b([2.26, 0.03, 1.7], [0, 2.2, -0.05], "#2f62a8", "matte", 0, [-0.16, 0, 0]), b([1.9, 0.34, 0.04], [0, 2.06, 0.66], W, "matte", 1),
    as(tinted(new THREE.CylinderGeometry(0.13, 0.19, 0.24, 10).translate(-0.5, 1.17, 0.2), "#cfd2d6"), "metal"), r([-0.36, 1.18, 0.2], [-0.2, 1.28, 0.2], 0.025, "#cfd2d6"), b([0.42, 0.08, 0.36], [-0.5, 1.03, 0.2], "#26262b"), b([0.3, 0.02, 0.24], [-0.5, 1.075, 0.2], "#ff7a22", "lamp"),
    ...[0.1, 0.32, 0.54, 0.76].map((x, i) => as(tinted(new THREE.CylinderGeometry(0.085, 0.085, 0.24, 8).translate(x, 1.13, 0.26), ["#c98a3a", "#8a4a22", "#d9c17a", "#b5522e"][i]!), "glass")),
    ...[-0.1, 0.02, 0.14].map((x) => as(tinted(new THREE.CylinderGeometry(0.035, 0.028, 0.08, 6).translate(x, 1.05, 0.44), "#a8622e"), "glass")), ...vendor(0.1, -0.45, "#d8d2c4"), ball([0.8, 1.98, 0.3], 0.05, "#fff0c0", "lamp"),
  ]),
  vadapav: () => merge([
    ...cart("#c8261e", 0), b([0.95, 0.5, 0.6], [-0.4, 1.13, 0.06], "#a9c4c8", "glass"), b([1, 0.04, 0.66], [-0.4, 1.4, 0.06], "#c9ccd0", "metal"), ...heap(0.38, 0.14, "#c98434", 0.075, 3),
    as(tinted(new THREE.CylinderGeometry(0.24, 0.16, 0.12, 10).translate(0.72, 0.95, -0.1), "#2b2b30"), "metal"), b([1.9, 0.36, 0.03], [0, 1.72, 0.47], "#ffd23a"), b([1.5, 0.12, 0.035], [0, 1.74, 0.475], "#a3171c"), r([0.92, 0.86, 0.45], [0.92, 1.9, 0.45], 0.02, "#8d9096"), r([-0.92, 0.86, 0.45], [-0.92, 1.9, 0.45], 0.02, "#8d9096"),
    ...umbrella(2.35, 1.12, 0, -0.1), ...vendor(0.25, -0.72, "#c7b18a"), ball([0.3, 1.56, 0.36], 0.045, "#fff0c0", "lamp"),
  ]),
  fruit: () => merge([
    ...cart(W, 1), ...heap(-0.66, 0.02, "#e8871e", 0.08, 4), ...heap(0, 0.02, "#7fa832", 0.085, 4), ...heap(0.64, 0.02, "#d9b524", 0.08, 4), ...heap(-0.33, -0.3, "#a8232a", 0.065, 3), ...heap(0.33, -0.3, "#c9402e", 0.065, 3),
    ...umbrella(2.25, 1.08, 0.15, -0.38), ...vendor(-0.35, -0.72, "#e4e0d4"),
  ]),
  tarp: () => merge([
    b([2, 0.06, 0.95], [0, 0.72, 0.1], "#8a6643"), b([2.04, 0.62, 0.02], [0, 0.42, 0.58], W, "matte", 1), ...[0.98, -0.98].flatMap((x) => [r([x, 0, 0.6], [x, 1.95, 0.6], 0.028, "#a38458", "matte"), r([x, 0, -0.72], [x, 2.25, -0.72], 0.028, "#a38458", "matte"), b([0.06, 0.7, 0.9], [x * 0.96, 0.36, 0.1], "#8a6643")]),
    b([1.16, 0.025, 1.72], [-0.56, 2.05, -0.04], W, "matte", 1, [0.2, 0, 0.09]), b([1.16, 0.025, 1.72], [0.56, 2.05, -0.04], W, "matte", 1, [0.2, 0, -0.09]),
    // Marigold garlands
    ...Array.from({ length: 11 }, (_, i) => r([-0.85 + i * 0.17, 1.86, 0.56], [-0.85 + i * 0.17, 1.2 + (i % 3) * 0.12, 0.56], 0.04, ["#f28c13", "#f6c21a", "#f4f0e2"][i % 3]!, "matte")),
    ...[-0.6, -0.1, 0.4].map((x, i) => as(tinted(new THREE.CylinderGeometry(0.2, 0.15, 0.14, 8).translate(x, 0.82, 0.1), "#9a7446"), "matte") && ball([x, 0.9, 0.1], [0.18, 0.1, 0.18], ["#c4204a", "#f28c13", "#e9dfc8"][i]!)), ...vendor(0.3, -0.45, "#7a4a86"),
  ]),
  pole: () => merge([
    r([0, 0, 0], [0, 8.5, 0], 0.13, W, "metal", 7, 0.08), b([1.5, 0.09, 0.09], [0, 8, 0], "#55524e", "metal"), b([1.1, 0.08, 0.08], [0, 7.5, 0], "#55524e", "metal"), ...[-0.65, 0, 0.65].map((x) => r([x, 8.02, 0], [x, 8.2, 0], 0.035, "#7c3f2c", "paint")),
    as(tinted(new THREE.CylinderGeometry(0.24, 0.24, 0.62, 8).translate(0, 6.6, -0.34), "#6f7a72"), "metal"), b([0.34, 0.5, 0.2], [0, 1.6, 0.18], "#7c8780", "metal"), r([0.1, 1.8, 0.14], [0.1, 6.2, 0.12], 0.02, "#1a1a1d", "matte"), r([-0.09, 1.8, 0.12], [-0.1, 7.4, 0.1], 0.016, "#1a1a1d", "matte"),
    b([0.42, 0.56, 0.02], [0, 2.4, 0.145], "#e8d34a"), b([0.36, 0.12, 0.022], [0, 2.52, 0.148], "#b3202a"),
  ]),
  man: () => person(false),
  woman: () => person(true),
  cow: () => merge([
    as(loft([{ z: -0.86, y: 0.98, w: 0.12, h: 0.16 }, { z: -0.7, y: 0.96, w: 0.25, h: 0.28 }, { z: -0.1, y: 0.9, w: 0.29, h: 0.32 }, { z: 0.42, y: 1.02, w: 0.24, h: 0.33 }, { z: 0.72, y: 1.12, w: 0.13, h: 0.2 }, { z: 0.95, y: 1.22, w: 0.11, h: 0.14 }], W, 10, 2), "matte", 1),
    as(loft([{ z: 0.86, y: 1.34, w: 0.1, h: 0.12 }, { z: 1.0, y: 1.3, w: 0.1, h: 0.12 }, { z: 1.2, y: 1.16, w: 0.065, h: 0.075 }], W, 8, 2), "matte", 1), ball([0, 1.13, 1.2], [0.065, 0.05, 0.05], "#3a2a24"),
    ...[0.16, -0.16].flatMap((x) => [r([x, 0, 0.44], [x, 0.8, 0.44], 0.05, "#cdbfa8", "matte", 5, 0.08), r([x, 0, -0.62], [x, 0.85, -0.62], 0.05, "#cdbfa8", "matte", 5, 0.09), r([x * 0.4, 1.42, 0.92], [x * 1.1, 1.62, 0.96], 0.028, "#5b4a3c", "matte", 5, 0.008), b([0.16, 0.05, 0.07], [x * 1.1, 1.36, 0.92], "#b59a7c")]), r([0, 1.1, -0.86], [0, 0.45, -0.94], 0.02, "#3a2a24", "matte"),
  ]),
  crates: () => {
    const q = rng(5);
    const out = [];
    for (const [x, z, n] of [[-0.3, 0, 3], [0.28, 0.05, 2]] as const) for (let i = 0; i < n; i++) out.push(b([0.52, 0.27, 0.4], [x + (q() - 0.5) * 0.05, 0.14 + i * 0.28, z + (q() - 0.5) * 0.05], ["#b8372c", "#2f6fa8", "#d9a62e"][(i + (x > 0 ? 1 : 0)) % 3]!, "matte", 1, [0, (q() - 0.5) * 0.2, 0]), b([0.44, 0.02, 0.32], [x, 0.285 + i * 0.28, z], "#1c1a1a"));
    return merge([...out, ball([0.3, 0.68, 0.05], [0.24, 0.13, 0.18], "#b59a6a")]);
  },
  bin: () => merge([
    ball([-0.25, 0.2, 0.05], [0.3, 0.22, 0.24], "#b59a6a", "matte", 1), ball([0.14, 0.19, -0.12], [0.28, 0.2, 0.25], "#c2a878", "matte", 1), ball([-0.05, 0.5, 0], [0.29, 0.17, 0.23], "#a88d5e", "matte", 1), as(tinted(new THREE.CylinderGeometry(0.21, 0.21, 0.62, 10).translate(0.38, 0.31, 0.24), "#2c5f9e"), "paint"), as(tinted(new THREE.CylinderGeometry(0.225, 0.225, 0.04, 10).translate(0.38, 0.5, 0.24), "#234c80"), "paint"),
  ]),
  tank: () => merge([
    b([1.7, 0.5, 1.7], [0, 0.25, 0], "#9a7058"), as(tinted(new THREE.LatheGeometry([[0, 0.5], [0.72, 0.5], [0.72, 0.8], [0.68, 0.84], [0.72, 0.88], [0.72, 1.2], [0.68, 1.24], [0.72, 1.28], [0.7, 1.6], [0.3, 1.86], [0.26, 1.96], [0, 1.96]].map(([x, y]) => new THREE.Vector2(x, y)), 12), "#1d1e22"), "paint"), r([0.7, 0.62, 0.2], [0.7, -0.6, 0.9], 0.03, "#8d9096"),
  ]),
};
const VEHICLES: Record<VehicleKind, () => THREE.BufferGeometry> = { taxi: () => saloon(true), hatch, auto, bus, truck, bike, scooter: () => merge(scooterParts()), motorbike };

const cache = new Map<string, THREE.BufferGeometry>();
export function model(kind: PropKind | VehicleKind): THREE.BufferGeometry {
  let g = cache.get(kind);
  if (!g) cache.set(kind, (g = (VEHICLES[kind as VehicleKind] ?? PROPS[kind as PropKind]!)()));
  return g;
}

/** A tree as bark plus a shell of leaf cards. spread, height and droop set the species. */
export function tree(kind: "peepal" | "rain") {
  const q = rng(kind === "rain" ? 21 : 8);
  const wide = kind === "rain";
  const [fork, rx, ry, cy] = wide ? [3.4, 4.6, 1.9, 6.9] : [2.7, 2.9, 2.7, 6.2];
  const wood = [rod([0, 0, 0], [0.12, fork, 0.05], 0.34, 0.24, "#7d6a58", 7), ...Array.from({ length: 5 }, (_, i) => {
    const a = (i / 5) * Math.PI * 2 + q();
    const k = 0.55 + q() * 0.25;
    return rod([0.12, fork - 0.15, 0.05], [Math.cos(a) * rx * k, cy + (q() - 0.4) * ry * 0.6, Math.sin(a) * rx * k], 0.16, 0.05, "#75624f", 5);
  })];
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const c = new THREE.Color();
  const v = new THREE.Vector3();
  const [ax, ay, n] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const lumps = Array.from({ length: 9 }, () => ({ p: new THREE.Vector3((q() - 0.5) * rx * 1.25, (q() - 0.45) * ry * 0.9, (q() - 0.5) * rx * 1.25), k: 0.42 + q() * 0.3 }));
  for (let i = 0; i < 170; i++) {
    const l = lumps[i % lumps.length]!;
    n.set(q() - 0.5, q() * 0.95 - 0.35, q() - 0.5).normalize();
    v.set(n.x * rx * l.k, n.y * ry * l.k * 1.1, n.z * rx * l.k).add(l.p);
    const size = 0.8 + q() * 0.75;
    ax.set(q() - 0.5, (q() - 0.5) * 0.5, q() - 0.5).normalize();
    ay.crossVectors(n, ax).normalize().lerp(ax.clone().cross(new THREE.Vector3(0, 1, 0)), 0.2).normalize();
    // Light as if the crown were one soft solid
    const out = v.clone().divide(new THREE.Vector3(rx, ry, rx)).add(new THREE.Vector3(0, 0.35, 0)).normalize();
    const shade = 0.5 + 0.5 * Math.min(1, Math.max(0, (v.y / ry + 1) / 1.7));
    c.setHSL(0.23 + q() * 0.07, 0.42 + q() * 0.12, (0.13 + q() * 0.07) * shade * 1.5);
    const corner = (sx: number, sy: number) => {
      pos.push(v.x + (ax.x * sx + ay.x * sy) * size, cy + v.y + (ax.y * sx + ay.y * sy) * size, v.z + (ax.z * sx + ay.z * sy) * size);
      nrm.push(out.x, out.y, out.z);
      uv.push((sx + 1) / 2, (sy + 1) / 2);
      col.push(c.r, c.g, c.b);
    };
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]] as const) corner(x, y);
  }
  const leaves = new THREE.BufferGeometry();
  leaves.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  leaves.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
  leaves.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  leaves.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  return { wood: merge(wood), leaves };
}

/** One span of overhead lines, a metre long; instances stretch it. uv.x = how much that line sags. */
export function wires() {
  const parts: THREE.BufferGeometry[] = [];
  for (const [x, y, sag, rad] of [[-0.65, 8.2, 1, 1], [0, 8.2, 1.1, 1], [0.65, 8.2, 0.9, 1], [-0.4, 7.52, 1.5, 1.2], [0.12, 6.3, 2.2, 2.2], [-0.05, 6.1, 2.9, 1.3]] as const) {
    const g = new THREE.CylinderGeometry(0.011 * rad, 0.011 * rad, 1, 3, 9, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
    const t = tinted(g);
    const uv = t.getAttribute("uv") as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, sag, 0);
    // The two ends sit on the poles; x and y stay in metres
    parts.push(t.translate(x, y, 0));
  }
  return merge(parts);
}
