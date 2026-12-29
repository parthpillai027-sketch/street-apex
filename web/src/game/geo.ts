import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { trackPoint } from "@apex/shared";

export type Paint = string | ((x: number, y: number, z: number) => THREE.Color);

/** Uniform attribute layout (position, normal, uv, color; no index) so anything merges with anything. */
export function tinted(geo: THREE.BufferGeometry, paint: Paint = "#ffffff"): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const pos = g.getAttribute("position");
  if (!g.getAttribute("normal")) g.computeVertexNormals();
  if (!g.getAttribute("uv")) g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2));
  for (const k of Object.keys(g.attributes)) if (!["position", "normal", "uv"].includes(k)) g.deleteAttribute(k);
  const col = new Float32Array(pos.count * 3);
  const flat = typeof paint === "string" ? new THREE.Color(paint) : null;
  for (let i = 0; i < pos.count; i++) {
    const c = flat ?? (paint as Exclude<Paint, string>)(pos.getX(i), pos.getY(i), pos.getZ(i));
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}

export function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts, false);
  if (!g) throw new Error("mergeGeometries failed");
  parts.forEach((p) => p.dispose());
  return g;
}

export function box(w: number, h: number, d: number, x = 0, y = 0, z = 0, paint: Paint = "#ffffff", ry = 0, rx = 0, rz = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx || ry || rz) g.rotateX(rx).rotateZ(rz).rotateY(ry);
  return tinted(g.translate(x, y, z), paint);
}

/** Cylinder between two points. */
export function rod(a: [number, number, number], b: [number, number, number], r: number, r2 = r, paint: Paint = "#ffffff", seg = 6) {
  const va = new THREE.Vector3(...a);
  const vb = new THREE.Vector3(...b);
  const dir = vb.clone().sub(va);
  const g = new THREE.CylinderGeometry(r2, r, dir.length(), seg, 1);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  const m = va.add(vb).multiplyScalar(0.5);
  return tinted(g.translate(m.x, m.y, m.z), paint);
}

export interface Section {
  z: number;
  x?: number;
  y: number;
  w: number;
  h: number;
  /** superellipse exponent: 2 = ellipse, higher = boxier */
  n?: number;
}

/** Skin a smooth body over cross-sections running along z. w/h are half extents. */
export function loft(sections: Section[], paint: Paint, around = 20, between = 4) {
  const keys = ["z", "x", "y", "w", "h", "n"] as const;
  const curves = keys.map((k) => sections.map((s) => s[k] ?? (k === "n" ? 2.4 : 0)));
  const rows = (sections.length - 1) * between + 1;
  const at = (vals: number[], f: number) => {
    const i = Math.min(vals.length - 2, Math.floor(f));
    const u = f - i;
    const [a, b, c, d] = [vals[Math.max(0, i - 1)]!, vals[i]!, vals[i + 1]!, vals[Math.min(vals.length - 1, i + 2)]!];
    return 0.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u ** 3);
  };
  const pos: number[] = [];
  const idx: number[] = [];
  for (let r = 0; r < rows; r++) {
    const f = r / between;
    const [z, x, y, w, h, n] = curves.map((c) => at(c, f)) as [number, number, number, number, number, number];
    for (let j = 0; j <= around; j++) {
      const a = (j / around) * Math.PI * 2 - Math.PI / 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      pos.push(x + Math.sign(c) * Math.abs(c) ** (2 / n) * Math.max(0.002, w), y + Math.sign(s) * Math.abs(s) ** (2 / n) * Math.max(0.002, h), z);
    }
  }
  const stride = around + 1;
  // Sections may run nose-to-tail or tail-to-nose; keep faces outward either way.
  const flip = sections[0]!.z < sections[sections.length - 1]!.z;
  for (let r = 0; r < rows - 1; r++)
    for (let j = 0; j < around; j++) {
      const a = r * stride + j;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      if (flip) idx.push(a, b, c, b, d, c);
      else idx.push(a, c, b, b, c, d);
    }
  for (const r of [0, rows - 1]) {
    const start = r * stride;
    const centre = pos.length / 3;
    let cx = 0;
    let cy = 0;
    for (let j = 0; j < around; j++) {
      cx += pos[(start + j) * 3]!;
      cy += pos[(start + j) * 3 + 1]!;
    }
    pos.push(cx / around, cy / around, pos[start * 3 + 2]!);
    for (let j = 0; j < around; j++) {
      const front = (r === 0) !== flip;
      if (front) idx.push(centre, start + j, start + j + 1);
      else idx.push(centre, start + j + 1, start + j);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // Weld the shading seam where the loop closes.
  const nrm = g.getAttribute("normal") as THREE.BufferAttribute;
  for (let r = 0; r < rows; r++) {
    const a = r * stride;
    const b = a + around;
    const v = new THREE.Vector3(nrm.getX(a) + nrm.getX(b), nrm.getY(a) + nrm.getY(b), nrm.getZ(a) + nrm.getZ(b)).normalize();
    nrm.setXYZ(a, v.x, v.y, v.z);
    nrm.setXYZ(b, v.x, v.y, v.z);
  }
  return tinted(g, paint);
}

export interface Blade {
  x: number;
  y: number;
  /** leading edge; the blade runs back from here */
  z: number;
  chord: number;
  /** radians, trailing edge up */
  pitch: number;
  /** radians about the car's long axis; +-90 degrees stands the blade on edge */
  roll?: number;
  /** thickness as a share of the chord */
  t?: number;
}

/** Skin an aerofoil through stations listed from the car's right (-x) to its left (+x). */
export function aerofoil(stations: Blade[], paint: Paint, between = 6) {
  const half = [0, 0.03, 0.12, 0.3, 0.55, 0.8, 1];
  const thick = [0, 0.45, 0.82, 1, 0.82, 0.42, 0.06];
  const ring = [...half.map((u, i) => [u, thick[i]! * 0.5]), ...half.slice(1, -1).map((u, i) => [u, -thick[i + 1]! * 0.5]).reverse()] as [number, number][];
  const curve = (pick: (b: Blade) => number) => {
    const c = new THREE.CatmullRomCurve3(stations.map((b, i) => new THREE.Vector3(pick(b), i, 0)), false, "centripetal");
    return (i: number, u: number) => c.getPoint((i + u) / (stations.length - 1)).x;
  };
  const [cx, cy, cz, cc, cp, cr, ct] = [(b: Blade) => b.x, (b: Blade) => b.y, (b: Blade) => b.z, (b: Blade) => b.chord, (b: Blade) => b.pitch, (b: Blade) => b.roll ?? 0, (b: Blade) => b.t ?? 0.09].map(curve) as ReturnType<typeof curve>[];
  const pos: number[] = [];
  const idx: number[] = [];
  const rows = (stations.length - 1) * between + 1;
  const n = ring.length;
  for (let r = 0; r < rows; r++) {
    const i = Math.min(stations.length - 2, Math.floor(r / between));
    const u = r / between - i;
    const [chord, pitch, roll, t] = [cc!(i, u), cp!(i, u), cr!(i, u), ct!(i, u)];
    for (const [along, up] of ring) {
      const back = along * chord;
      const v = up * chord * t;
      const h = back * Math.sin(pitch) + v * Math.cos(pitch);
      pos.push(cx!(i, u) - Math.sin(roll) * h, cy!(i, u) + Math.cos(roll) * h, cz!(i, u) - back * Math.cos(pitch) + v * Math.sin(pitch));
    }
  }
  for (let r = 0; r < rows - 1; r++)
    for (let j = 0; j < n; j++) {
      const [a, b] = [r * n + j, r * n + ((j + 1) % n)];
      idx.push(a, a + n, b, b, a + n, b + n);
    }
  for (let j = 1; j < n - 1; j++) {
    const e = (rows - 1) * n;
    idx.push(0, j, j + 1, e, e + j + 1, e + j);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return tinted(g, paint);
}

/** Flat plate cut to a side-view outline of [z, y] points, `w` wide and centred on x. */
export function plate(outline: [number, number][], x: number, w: number, paint: Paint, curved = false) {
  const pts = outline.map(([z, y]) => new THREE.Vector2(-z, y));
  const shape = curved ? new THREE.Shape(new THREE.SplineCurve([...pts, pts[0]!]).getPoints(outline.length * 6)) : new THREE.Shape(pts);
  const g = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false, curveSegments: 4 });
  return tinted(g.rotateY(Math.PI / 2).translate(x - w / 2, 0, 0), paint);
}

/** Flat plate cut to a top-view outline of [x, z] points, from y up by h. */
export function deck(outline: [number, number][], y: number, h: number, paint: Paint) {
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, -z))), { depth: h, bevelEnabled: false });
  return tinted(g.rotateX(-Math.PI / 2).translate(0, y, 0), paint);
}

/**
 * Sweep a cross-section along the track. Profile points are [lateral, y], ordered so the
 * visible face is on the left when walking the profile and looking down the road.
 * uv = (metres along the profile, metres along the track).
 */
export function sweep(profile: [number, number][], s0: number, s1: number, step = 4, paint?: (s: number, i: number) => THREE.Color, flip = false) {
  const n = Math.max(1, Math.round((s1 - s0) / step));
  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const across = [0];
  for (let i = 1; i < profile.length; i++) across.push(across[i - 1]! + Math.hypot(profile[i]![0] - profile[i - 1]![0], profile[i]![1] - profile[i - 1]![1]));
  const white = new THREE.Color(1, 1, 1);
  // Vertices are doubled per profile segment so edges stay crisp.
  for (let r = 0; r <= n; r++) {
    const s = s0 + ((s1 - s0) * r) / n;
    const p = trackPoint(s);
    for (let i = 0; i < profile.length - 1; i++)
      for (const e of [i, i + 1]) {
        const [lat, y] = profile[e]!;
        pos.push(p.x + p.tz * lat, y, p.z - p.tx * lat);
        uv.push(across[e]!, s);
        const c = paint ? paint(s, i) : white;
        col.push(c.r, c.g, c.b);
      }
  }
  const stride = (profile.length - 1) * 2;
  for (let r = 0; r < n; r++)
    for (let i = 0; i < profile.length - 1; i++) {
      const a = r * stride + i * 2;
      const [b, c, d] = [a + 1, a + stride, a + stride + 1];
      if (flip) idx.push(a, b, c, b, d, c);
      else idx.push(a, c, b, b, c, d);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, srgb = true) {
  const el = document.createElement("canvas");
  el.width = w;
  el.height = h;
  draw(el.getContext("2d")!);
  const t = new THREE.CanvasTexture(el);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export interface Place {
  x: number;
  y?: number;
  z: number;
  ry?: number;
  scale?: number | [number, number, number];
  color?: string;
  /** 0 clean .. 1 filthy, and a random number for everything else that should differ */
  dirt?: number;
  seed?: number;
}
const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const E = new THREE.Euler();
export function fillInstances(mesh: THREE.InstancedMesh, places: Place[]) {
  const c = new THREE.Color();
  places.forEach((p, i) => {
    const s = p.scale ?? 1;
    const sc = typeof s === "number" ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s);
    M.compose(new THREE.Vector3(p.x, p.y ?? 0, p.z), Q.setFromEuler(E.set(0, p.ry ?? 0, 0)), sc);
    mesh.setMatrixAt(i, M);
    if (p.color) mesh.setColorAt(i, c.set(p.color));
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
}
