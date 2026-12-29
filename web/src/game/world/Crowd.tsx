"use client";
import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { U } from "../atmosphere";
import { canvasTexture, rng, type Place } from "../geo";
import { surface, withSurface } from "../pbr";
import { useGame } from "../store";
import { model, tree, wires } from "./models";
import { contactMaterial, print, quad, wallPrint, type Print } from "./contact";
import { reaches } from "./sunlight";
import { KINDS, LOOPS, SIZE, along, getStreet, poseAt, type PropKind, type VehicleKind } from "./street";

/**
 * Street life. One InstancedMesh per kind for the whole city, holding only what stands near the
 * camera and in front of it, so thousands of objects cost a few dozen draw calls.
 */

const VARY = "attribute vec3 aVary; varying vec3 vVary; varying float vHigh;";
/** aVary = dirt, seed, how far this kind is drawn. Things shrink away over the last stretch rather than popping. */
const PLACE = "vVary=aVary; vHigh=position.y; transformed*=1.-smoothstep(aVary.z*.86,aVary.z,distance(cameraPosition.xz,instanceMatrix[3].xz));";
const vary = (body = "") => ({ head: `${VARY} uniform float uTime; varying vec2 vPart;`, uniforms: { uTime: U.uTime, uLamps: U.uLamps }, body: `${PLACE}
  vPart=uv; vPbrP=position+aVary.y*37.;
  #ifdef USE_INSTANCING_COLOR
    vColor.rgb=color.rgb*mix(vec3(1.),instanceColor.rgb,uv.x);
  #endif
  ${body}` });
/** Dust from the ground up, blotches everywhere else, both in proportion to how dirty this one is. */
const DIRT = `float blot=smoothstep(.35,.75,fract(sin(dot(floor(vPbrP.xyz*2.7),vec3(12.9,78.2,37.7)))*43758.)*.25+dot(pbrC/uPbrMean,vec3(.33))*.5);
  float dust=clamp(vVary.x*(.22+.75*(1.-smoothstep(.1,1.1,vHigh))+.35*blot),0.,.86);`;

function streetMaterial() {
  return withSurface(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide }), "plaster", {
    key: "street", tint: 1, bump: 0.12, vertex: vary(),
    fragment: {
      head: "varying vec3 vVary; varying float vHigh; varying vec2 vPart; uniform float uLamps,uPower; float finish;",
      colour: `finish=floor(vPart.y*5.+.5); ${DIRT}
        if(finish>4.5) dust*=.3;
        diffuseColor.rgb=mix(diffuseColor.rgb*(.86+.28*fract(vVary.y)),vec3(.2,.155,.115),dust*.75);`,
      rough: `roughnessFactor=finish<.5?.3:finish<1.5?.9:finish<2.5?.82:finish<3.5?.07:finish<4.5?.34:.4;
        roughnessFactor=mix(roughnessFactor,.95,dust); metalnessFactor=finish>3.5&&finish<4.5?.85*(1.-dust):0.;
        if(finish>4.5&&vVary.y<1.) totalEmissiveRadiance+=diffuseColor.rgb*(.12*uPower+(diffuseColor.g>.2?3.2:1.3)*uLamps);`,
      uniforms: { uLamps: U.uLamps, uPower: U.uPower },
    },
  });
}

/** Shop names. Invented, as are the numbers. */
const SHOPS: [string, string, string, string][] = [
  ["श्री गणेश स्टोअर्स", "KIRANA & GENERAL", "#b3161c", "#ffe9b8"], ["Mahesh Medical", "CHEMIST · 24 HRS", "#f4f4ee", "#12703a"], ["New Bharat Saloon", "GENTS HAIR CUTTING", "#14416b", "#ffffff"], ["Rupa Tailors", "SUITS · SAFARI", "#f2c417", "#7a1620"],
  ["मामा चहा", "SPECIAL CUTTING", "#6d1f14", "#ffd23a"], ["Diamond Electricals", "FANS · WIRES · REPAIR", "#0f5f8f", "#fff36b"], ["Anand Bhuvan", "PURE VEG", "#1f7a3d", "#ffffff"], ["Star Mobile", "RECHARGE · REPAIR", "#d6266e", "#ffffff"],
  ["सागर वडापाव", "GARMA GARAM", "#e3661b", "#fff4d6"], ["Patil Hardware", "PAINTS · PIPES", "#2d2f8f", "#ffffff"], ["City Watch Co.", "SINCE 1961", "#efe5cd", "#3a1d14"], ["Laxmi Jewellers", "GOLD · SILVER", "#5d0f2b", "#f2cf6b"],
  ["Gokul Dairy", "MILK · LASSI", "#dff1ff", "#0c4d92"], ["Modern Book Depot", "SCHOOL · COLLEGE", "#f0b21c", "#142a63"], ["कोकण मसाले", "FRESH GROUND", "#a32514", "#ffe08a"], ["Raj Footwear", "WHOLESALE RATES", "#111216", "#ffce3a"],
  ["Om Xerox", "PRINT · LAMINATION", "#ffffff", "#c81a1a"], ["Victory Cycle Mart", "PARTS · PUNCTURE", "#0f7f72", "#ffffff"], ["Jai Hind Sweets", "FARSAN · MITHAI", "#c7224a", "#ffeec2"], ["Metro Opticals", "EYE TESTING FREE", "#ecece8", "#1b3f86"],
  ["बॉम्बे बँड", "WEDDING ORDERS", "#751a7c", "#ffd84a"], ["Prakash Lodge", "ROOMS", "#31573a", "#f6efd4"], ["Kohinoor Dry Clean", "1 DAY SERVICE", "#0d6aa8", "#ffffff"], ["Fancy Sarees", "SALE · SALE", "#e01f5a", "#fff2b0"],
  ["आई भोजनालय", "RICE PLATE", "#efe0b4", "#9a1616"], ["Sagar Travels", "GOA · SHIRDI", "#143c7a", "#ffd23a"], ["Royal Paan", "BANARASI · MAGHAI", "#175c2b", "#ffdf66"], ["Bright Studio", "PASSPORT PHOTO", "#f6d21f", "#111111"],
  ["Apna Bazaar Stores", "ALL ITEMS", "#c03a17", "#ffffff"], ["Noor Bakery", "PAV · KHARI", "#f1ddba", "#5c2a12"], ["Super Tyre Works", "PUNCTURE", "#1b1b1e", "#ff8c1a"], ["Shanti Flour Mill", "CHAKKI", "#e8e2d0", "#7a3d10"],
];
const BLADES: [string, string, string][] = [
  ["LODGE", "#c8141c", "#ffffff"], ["लॉज", "#14416b", "#ffd23a"], ["MEDICAL", "#f4f4ee", "#12703a"], ["TAILOR", "#f2c417", "#7a1620"], ["DENTIST", "#ffffff", "#0c5ea8"], ["हॉटेल", "#a3171c", "#ffe9b8"], ["XEROX", "#ffffff", "#c81a1a"], ["COACHING", "#1b2f7a", "#ffdf4a"],
  ["BAR", "#111216", "#ff4a6a"], ["CLINIC", "#e9f2f0", "#0f7a5e"], ["SAREES", "#d6266e", "#fff2b0"], ["बँक", "#0d4f8f", "#ffffff"], ["TYPING", "#efe5cd", "#3a1d14"], ["GYM", "#e3661b", "#111111"], ["OPTICAL", "#143c7a", "#ffffff"], ["STUDIO", "#f6d21f", "#111111"],
];
/** 32 wide boards above, 16 tall blades below, all on one sheet */
function signSheet() {
  const paint = (c: CanvasRenderingContext2D) => {
    c.textAlign = "center";
    c.textBaseline = "middle";
    const fit = (text: string, font: string, px: number, width: number) => {
      c.font = `${font.replace("$", `${px}px`)}`;
      c.font = font.replace("$", `${Math.min(px, (px * width) / c.measureText(text).width)}px`);
    };
    const deva = (t: string) => /[\u0900-\u097f]/.test(t);
    SHOPS.forEach(([name, sub, bg, ink], i) => {
      const [x, y] = [(i % 4) * 512, Math.floor(i / 4) * 128];
      c.fillStyle = bg;
      c.fillRect(x, y, 512, 128);
      c.strokeStyle = ink;
      c.lineWidth = i % 3 ? 3 : 7;
      c.strokeRect(x + 7, y + 7, 498, 114);
      c.fillStyle = ink;
      fit(name, deva(name) || i % 3 === 0 ? `$ "Yatra One", sans-serif` : `${i % 2 ? 800 : 700} $ "Saira Variable", sans-serif`, 66, 460);
      c.fillText(name, x + 256, y + 53);
      fit(sub, `600 $ "Saira Variable", sans-serif`, 24, 400);
      c.fillText(sub, x + 256, y + 102);
    });
    BLADES.forEach(([name, bg, ink], i) => {
      const x = i * 128;
      c.fillStyle = bg;
      c.fillRect(x, 1024, 128, 512);
      c.strokeStyle = ink;
      c.lineWidth = 5;
      c.strokeRect(x + 7, 1031, 114, 498);
      c.save();
      c.translate(x + 66, 1280);
      c.rotate(-Math.PI / 2);
      c.fillStyle = ink;
      fit(name, deva(name) ? `$ "Yatra One", sans-serif` : `800 $ "Saira Variable", sans-serif`, 92, 440);
      c.fillText(name, 0, 4);
      c.restore();
    });
  };
  const t = canvasTexture(2048, 1536, paint);
  void Promise.all([document.fonts.load('80px "Yatra One"', "आई Aa"), document.fonts.load('700 80px "Saira Variable"')]).then(() => {
    paint((t.image as HTMLCanvasElement).getContext("2d")!);
    t.needsUpdate = true;
  }, () => {});
  return t;
}

/** Clumps of leaves for the tree cards */
function leafSheet() {
  return canvasTexture(256, 256, (c) => {
    const q = rng(14);
    for (let i = 0; i < 150; i++) {
      const a = q() * 6.28;
      const d = Math.sqrt(q()) * 104;
      c.save();
      c.translate(128 + Math.cos(a) * d, 128 + Math.sin(a) * d);
      c.rotate(q() * 6.28);
      const v = 150 + q() * 105;
      c.fillStyle = `rgb(${v},${v},${v * 0.92})`;
      c.beginPath();
      c.ellipse(0, 0, 17 + q() * 8, 7 + q() * 4, 0, 0, 7);
      c.fill();
      c.restore();
    }
  });
}

interface Layer {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  shadow: boolean;
}
interface Contact {
  p: Print;
  x: number;
  y: number;
  z: number;
  ry: number;
  s: number;
  w?: number;
}
interface Batch {
  layers: Layer[];
  /** matrix wins over position, turn and scale */
  places: (Place & { matrix?: number[] })[];
  far: number;
  /** height, for how far its shadow falls */
  tall?: number;
}

const CELL = 48;
const m4 = new THREE.Matrix4();
const quat = new THREE.Quaternion();
const up = new THREE.Vector3(0, 1, 0);
const pos = new THREE.Vector3();
const scl = new THREE.Vector3();
const tone = new THREE.Color();

function emptyMesh(l: Layer, capacity: number) {
  // Shares the model's vertices; only the per-instance attribute is its own
  const g = new THREE.InstancedBufferGeometry();
  g.index = l.geometry.index;
  for (const [k, a] of Object.entries(l.geometry.attributes)) g.setAttribute(k, a);
  g.setAttribute("aVary", new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage));
  g.instanceCount = Infinity;
  const mesh = new THREE.InstancedMesh(g, l.material, capacity);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.castShadow = l.shadow;
  mesh.receiveShadow = true;
  mesh.layers.set(1);
  mesh.count = 0;
  // Sorted by which shadow map they can reach: [near map] [far map] [neither]. Each map draws only its share.
  let all = 0;
  mesh.onBeforeShadow = (_r, _o, _c, cam: THREE.Camera) => {
    all = mesh.count;
    mesh.count = (mesh.userData.reach as [number, number])[cam.userData.cascade as 0 | 1] ?? all;
  };
  mesh.onAfterShadow = () => void (mesh.count = all);
  return mesh;
}
const upload = (mesh: THREE.InstancedMesh, n: number, near: number, far: number) => {
  mesh.count = n;
  mesh.userData.reach = [near, far];
  for (const a of [mesh.instanceMatrix, mesh.instanceColor!, mesh.geometry.getAttribute("aVary") as THREE.InstancedBufferAttribute]) {
    a.clearUpdateRanges();
    a.addUpdateRange(0, n * a.itemSize);
    a.needsUpdate = n > 0;
  }
};

/** The camera's view as a flat wedge. Things just outside or behind it still count, for the shadows they throw. */
const view = { x: 0, z: 0, dx: 0, dz: 1, cos: 0, sin: 1 };
function look(camera: THREE.Camera) {
  const e = camera.matrixWorld.elements;
  const p = camera.projectionMatrix.elements;
  const d = Math.hypot(e[8]!, e[10]!) || 1;
  const half = Math.min(1.45, Math.atan((1 + Math.abs(p[8]!)) / p[0]!) + 0.16);
  Object.assign(view, { x: e[12]!, z: e[14]!, dx: -e[8]! / d, dz: -e[10]! / d, cos: Math.cos(half), sin: Math.sin(half) });
}
function visible(x: number, z: number, r: number, far: number) {
  const dx = x - view.x;
  const dz = z - view.z;
  const d2 = dx * dx + dz * dz;
  if (d2 > (far + r) ** 2) return false;
  if (d2 < (r + 40) ** 2) return true;
  const ahead = dx * view.dx + dz * view.dz;
  const across = Math.abs(dx * view.dz - dz * view.dx);
  return across * view.cos - ahead * view.sin < r + 6;
}

/** Things that stay put: sorted into map cells once, then copied to the GPU a cell at a time as the camera moves. */
class Field {
  readonly meshes: THREE.InstancedMesh[];
  private cells: { x: number; z: number; from: number; n: number }[] = [];
  private mat: Float32Array;
  private col: Float32Array;
  private vary: Float32Array;
  constructor(private batch: Batch) {
    const { places } = batch;
    const key = (p: Place) => Math.floor(p.x / CELL) * 1000 + Math.floor(p.z / CELL);
    const sorted = [...places].sort((a, b) => key(a) - key(b));
    this.mat = new Float32Array(places.length * 16);
    this.col = new Float32Array(places.length * 3);
    this.vary = new Float32Array(places.length * 3);
    let last = NaN;
    sorted.forEach((p, i) => {
      const s = p.scale ?? 1;
      if (typeof s === "number") scl.setScalar(s);
      else scl.set(...s);
      m4.compose(pos.set(p.x, p.y ?? 0, p.z), quat.setFromAxisAngle(up, p.ry ?? 0), scl).toArray(this.mat, i * 16);
      if (p.matrix) this.mat.set(p.matrix, i * 16);
      tone.set(p.color ?? "#ffffff").toArray(this.col, i * 3);
      this.vary.set([p.dirt ?? 0.3, p.seed ?? 0.5, batch.far], i * 3);
      const k = key(p);
      if (k !== last) this.cells.push({ x: (Math.floor(p.x / CELL) + 0.5) * CELL, z: (Math.floor(p.z / CELL) + 0.5) * CELL, from: i, n: 0 });
      this.cells[this.cells.length - 1]!.n++;
      last = k;
    });
    this.meshes = batch.layers.map((l) => emptyMesh(l, Math.max(1, places.length)));
  }
  fill(reach: number) {
    const far = this.batch.far * reach;
    const [first] = this.meshes;
    const M = first!.instanceMatrix.array as Float32Array;
    const C = first!.instanceColor!.array as Float32Array;
    const V = (first!.geometry.getAttribute("aVary") as THREE.BufferAttribute).array as Float32Array;
    let n = 0;
    const ends: [number, number] = [0, 0];
    const seen = this.cells.filter((c) => visible(c.x, c.z, CELL * 0.72, far));
    // Refilled every few metres, so allow for the maps moving on in between
    const r = CELL * 0.72 + 9;
    const map = (c: { x: number; z: number }) => (reaches(0, c.x, c.z, r, this.batch.tall ?? 4) ? 0 : reaches(1, c.x, c.z, r, this.batch.tall ?? 4) ? 1 : 2);
    for (const wanted of [0, 1, 2]) for (const c of seen) {
      if (map(c) !== wanted) continue;
      M.set(this.mat.subarray(c.from * 16, (c.from + c.n) * 16), n * 16);
      C.set(this.col.subarray(c.from * 3, (c.from + c.n) * 3), n * 3);
      V.set(this.vary.subarray(c.from * 3, (c.from + c.n) * 3), n * 3);
      n += c.n;
      if (wanted < 2) ends[wanted as 0 | 1] = n;
    }
    ends[1] = Math.max(ends[0], ends[1]);
    for (let i = 0; i < n; i++) V[i * 3 + 2] = far;
    for (const m of this.meshes) {
      if (m !== first) {
        (m.instanceMatrix.array as Float32Array).set(M.subarray(0, n * 16));
        (m.instanceColor!.array as Float32Array).set(C.subarray(0, n * 3));
        ((m.geometry.getAttribute("aVary") as THREE.BufferAttribute).array as Float32Array).set(V.subarray(0, n * 3));
      }
      upload(m, n, ...ends);
    }
  }
}

/** Seconds on the clock every player shares, so everyone sees the same bus in the same place. */
export const trafficTime = () => Date.now() / 1000;
const pose = { x: 0, z: 0, ry: 0 };

class Traffic {
  readonly meshes = new Map<VehicleKind, THREE.InstancedMesh>();
  private hubs = LOOPS.map((l) => {
    const [x, z] = [l.x.reduce((a, b) => a + b, 0) / l.x.length, l.z.reduce((a, b) => a + b, 0) / l.z.length];
    let r = 0;
    for (let i = 0; i < l.x.length; i += 5) r = Math.max(r, Math.hypot(l.x[i]! - x, l.z[i]! - z));
    return { x, z, r };
  });
  private tones = LOOPS.map((l) => l.vehicles.map((v) => new THREE.Color(v.color)));
  readonly contact: THREE.InstancedMesh;
  private live: { x: number; z: number; ry: number; map: 0 | 1 | 2; v: (typeof LOOPS)[number]["vehicles"][number]; tone: THREE.Color }[] = [];
  constructor(material: THREE.Material, contact: THREE.Material, private prints: Record<string, Print>, private far: number) {
    const count = new Map<VehicleKind, number>();
    for (const l of LOOPS) for (const v of l.vehicles) count.set(v.kind, (count.get(v.kind) ?? 0) + 1);
    for (const [k, n] of count) this.meshes.set(k, emptyMesh({ geometry: model(k), material, shadow: true }, n));
    this.contact = emptyMesh({ geometry: quad(), material: contact, shadow: false }, LOOPS.reduce((n, l) => n + l.vehicles.length, 0));
  }
  fill(reach: number, t: number) {
    const far = this.far * reach;
    const live = this.live;
    live.length = 0;
    LOOPS.forEach((l, i) => {
      const hub = this.hubs[i]!;
      if (!visible(hub.x, hub.z, hub.r, far)) return;
      l.vehicles.forEach((v, j) => {
        poseAt(l, along(l, v, t), v.kind, v.off, pose);
        const r = SIZE[v.kind][1];
        if (!visible(pose.x, pose.z, r + 8, far)) return;
        live.push({ ...pose, map: reaches(0, pose.x, pose.z, r, 3.4) ? 0 : reaches(1, pose.x, pose.z, r, 3.4) ? 1 : 2, v, tone: this.tones[i]![j]! });
      });
    });
    const n = new Map<VehicleKind, [number, number, number]>();
    let k = 0;
    const under = this.contact.geometry.getAttribute("aVary") as THREE.InstancedBufferAttribute;
    for (const wanted of [0, 1, 2] as const) for (const c of live) {
      if (c.map !== wanted) continue;
      const { v } = c;
      const mesh = this.meshes.get(v.kind)!;
      const ends = n.get(v.kind) ?? [0, 0, 0];
      const at = ends[2];
      for (let m = wanted; m < 3; m++) ends[m] = at + 1;
      n.set(v.kind, ends);
      m4.compose(pos.set(c.x, 0, c.z), quat.setFromAxisAngle(up, c.ry), scl.setScalar(v.scale)).toArray(mesh.instanceMatrix.array, at * 16);
      c.tone.toArray(mesh.instanceColor!.array, at * 3);
      (mesh.geometry.getAttribute("aVary") as THREE.InstancedBufferAttribute).setXYZ(at, v.dirt, v.seed, far);
      const p = this.prints[v.kind]!;
      lay(p, c.x, 0, c.z, c.ry, v.scale).toArray(this.contact.instanceMatrix.array, k * 16);
      under.setXYZ(k++, p.tile, DARK, CONTACT_FAR * reach);
    }
    for (const [kind, m] of this.meshes) {
      const [a, b, c] = n.get(kind) ?? [0, 0, 0];
      upload(m, c, a, Math.max(a, b));
    }
    upload(this.contact, k, 0, 0);
  }
}

/** Contact shadows: how dark at their darkest, and how far off they are still worth drawing */
const DARK = 0.92;
const CONTACT_FAR = 170;
const shift = new THREE.Vector3();
/** The matrix that puts a print under an object standing at x, z */
function lay(p: Print, x: number, y: number, z: number, ry: number, s = 1, w = p.w) {
  shift.set(p.x * s, 0, p.z * s).applyAxisAngle(up, ry);
  return m4.compose(pos.set(x + shift.x, y + 0.006, z + shift.z), quat.setFromAxisAngle(up, ry), scl.set(w * s, 1, p.l * s));
}

/** How far each kind is worth drawing, metres */
const FAR: Record<PropKind | "parked" | "traffic", number> = {
  parked: 300, traffic: 430, chai: 230, vadapav: 230, fruit: 230, tarp: 230, crates: 130, bin: 130, man: 170, woman: 170, cow: 190, pole: 420, wire: 300, peepal: 620, rain: 620, tank: 380, board: 330, blade: 420,
};

function build() {
  const street = streetMaterial();
  const { props, parked, lots } = getStreet();
  const sheet = signSheet();
  const sway = "{ float ph=instanceMatrix[3].x*.21+instanceMatrix[3].z*.17; float k=max(position.y-3.,0.)*.012; transformed.x+=sin(uTime*1.1+ph+position.z*.5)*k; transformed.z+=cos(uTime*.9+ph+position.x*.5)*k; }";
  const bark = surface("bark", { key: "tree", tint: 0.7, vertex: vary() });
  const leaves = new THREE.MeshStandardMaterial({ vertexColors: true, map: leafSheet(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8, envMapIntensity: 0.6 });
  leaves.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = U.uTime;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", `#include <common>\n${VARY} uniform float uTime;`).replace("#include <begin_vertex>", `#include <begin_vertex>\n${PLACE} ${sway}`);
    // City trees are grey with dust
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vVary;").replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb=mix(diffuseColor.rgb*(.8+.5*vVary.y),vec3(.17,.15,.1),vVary.x*.42);")
      // Both faces of a card are lit as the outside of the crown
      .replace("#include <normal_fragment_begin>", "vec3 normal=normalize(vNormal); vec3 nonPerturbedNormal=normal;");
  };
  leaves.customProgramCacheKey = () => "leaves";
  const line = new THREE.MeshBasicMaterial({ color: "#0b0a0c" });
  line.onBeforeCompile = (sh) => {
    // Sag grows with the span; far wires are kept a pixel or so thick
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute vec3 aVary;").replace("#include <begin_vertex>", `#include <begin_vertex>
      float len=length(instanceMatrix[2].xyz), far=distance(cameraPosition.xz,(instanceMatrix*vec4(0.,0.,position.z,1.)).xz);
      transformed.xy+=normal.xy*far*.00055; transformed.y-=uv.x*(.012+.02*aVary.y)*len*4.*position.z*(1.-position.z);`);
  };
  line.customProgramCacheKey = () => "wires";
  const sign = (tall: boolean) => {
    const g = tall ? new THREE.PlaneGeometry(0.9, 3.4) : new THREE.PlaneGeometry(4, 1);
    const back = new THREE.BoxGeometry(tall ? 0.94 : 4.06, tall ? 3.44 : 1.06, 0.1).translate(0, 0, -0.052);
    const m = withSurface(new THREE.MeshStandardMaterial({ vertexColors: true, map: sheet, emissiveMap: sheet, emissive: "#ffffff" }), "steel", {
      key: `sign${tall}`, bump: 0.15, tint: 1, rough: 1, metal: 0,
      vertex: { ...vary(), body: `${PLACE} vPbrP=position+aVary.y*37.; float cell=floor(aVary.y*${tall ? "16." : "32."});
        vec2 su=${tall ? "vec2((cell+uv.x)/16.,uv.y/3.)" : "vec2((mod(cell,4.)+uv.x)/4.,1./3.+(7.-floor(cell/4.)+uv.y)/12.)"}; vMapUv=su; vEmissiveMapUv=su;
        #ifdef USE_INSTANCING_COLOR
          vColor.rgb=instanceColor.rgb;
        #endif` },
      fragment: {
        head: "varying vec3 vVary; uniform float uLamps;", uniforms: { uLamps: U.uLamps },
        // Sun-bleached, then streaked with rust and soot from the top edge
        colour: `float rust=smoothstep(.5,1.15,vVary.x*.75+dot(pbrC/uPbrMean,vec3(.33))*.34); vec3 plain=vec3(dot(diffuseColor.rgb,vec3(.33)));
          diffuseColor.rgb=mix(mix(diffuseColor.rgb,plain+.06,vVary.x*.45),vec3(.13,.085,.06),rust*.8);`,
        rough: "roughnessFactor=mix(.45,.95,vVary.x); totalEmissiveRadiance*=(1.-rust)*step(.35,fract(vVary.y*91.7))*max(uLamps-.3,0.)*1.1;",
      },
    });
    const paint = (geo: THREE.BufferGeometry) => geo.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(geo.getAttribute("position").count * 3).fill(1), 3));
    paint(g);
    // Tall blades are read from both sides
    if (tall) m.side = THREE.DoubleSide;
    const casing = back;
    const uv = casing.getAttribute("uv") as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 0, FINISH_STEEL);
    casing.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(uv.count * 3).fill(0.12), 3));
    return tall ? [{ geometry: g, material: m, shadow: true }] : [{ geometry: g, material: m, shadow: false }, { geometry: casing, material: street, shadow: true }];
  };

  const batches: Batch[] = [];
  const one = (geometry: THREE.BufferGeometry): Layer[] => [{ geometry, material: street, shadow: true }];
  const prints: Record<string, Print> = {};
  const contacts: Contact[] = [];
  /** Everything on the ground leaves a print there */
  const stand = (name: string, g: THREE.BufferGeometry, places: Place[]) => {
    const p = print(name, g);
    for (const q of places) contacts.push({ p, x: q.x, y: q.y ?? 0, z: q.z, ry: q.ry ?? 0, s: typeof q.scale === "number" ? q.scale : q.scale?.[0] ?? 1 });
    return p;
  };
  for (const k of Object.keys(SIZE) as VehicleKind[]) {
    prints[k] = stand(k, model(k), parked.filter((p) => p.kind === k));
    const places = parked.filter((p) => p.kind === k).map((p) => ({ ...p, y: 0, seed: PARKED + (p.seed ?? 0.5) }));
    if (places.length) batches.push({ layers: one(model(k)), places, far: k === "scooter" || k === "motorbike" ? 210 : FAR.parked });
  }
  for (const k of ["chai", "vadapav", "fruit", "tarp", "pole", "man", "woman", "cow", "crates", "bin", "tank"] as const) {
    batches.push({ layers: one(model(k)), places: props[k], far: FAR[k], tall: k === "pole" ? 9 : 4 });
    if (k !== "tank") stand(k, model(k), props[k]);
  }
  for (const k of ["peepal", "rain"] as const) {
    const t = tree(k);
    batches.push({ layers: [{ geometry: t.wood, material: bark, shadow: true }, { geometry: t.leaves, material: leaves, shadow: true }], places: props[k], far: FAR[k], tall: 11 });
    stand(k, t.wood, props[k]);
  }
  batches.push({ layers: sign(false), places: props.board, far: FAR.board }, { layers: sign(true), places: props.blade, far: FAR.blade });
  batches.push({ layers: [{ geometry: wires(), material: line, shadow: false }], places: props.wire, far: FAR.wire });
  const wall = wallPrint();
  for (const l of lots) {
    const { w, d } = KINDS[l.variant]!;
    contacts.push({ p: wall, x: l.x + (Math.sin(l.ry!) * d) / 2, y: 0.16, z: l.z + (Math.cos(l.ry!) * d) / 2, ry: l.ry!, s: 1, w });
  }
  const contact = contactMaterial();
  const fields = [...batches.map((b) => new Field(b)), new Field({
    layers: [{ geometry: quad(), material: contact, shadow: false }], far: CONTACT_FAR,
    places: contacts.map((c) => ({ x: c.x, z: c.z, dirt: c.p.tile, seed: DARK, matrix: lay(c.p, c.x, c.y, c.z, c.ry, c.s, c.w).toArray() })),
  })];
  return { fields, traffic: new Traffic(street, contact, prints, FAR.traffic) };
}
const FINISH_STEEL = 0.2;
/** Added to the seed of anything parked: its lamps are off */
const PARKED = 2;

export function Crowd() {
  const quality = useGame((s) => s.quality);
  const reach = quality === "low" ? 0.55 : quality === "medium" ? 0.8 : 1;
  const all = useMemo(build, []);
  const meshes = useMemo(() => [...all.fields.flatMap((f) => f.meshes), ...all.traffic.meshes.values(), all.traffic.contact], [all]);
  const last = useMemo(() => ({ x: Infinity, z: 0, dx: 0, dz: 0, cos: 0 }), []);
  useEffect(() => void (last.x = Infinity), [reach, last]);
  useFrame(({ camera }) => {
    look(camera);
    all.traffic.fill(reach, trafficTime());
    // Standing things are only sorted again once the view has really changed
    if (Math.hypot(view.x - last.x, view.z - last.z) < 5 && view.dx * last.dx + view.dz * last.dz > 0.998 && Math.abs(view.cos - last.cos) < 0.02) return;
    Object.assign(last, { x: view.x, z: view.z, dx: view.dx, dz: view.dz, cos: view.cos });
    for (const f of all.fields) f.fill(reach);
  });
  return meshes.map((m) => <primitive key={m.id} object={m} dispose={null} />);
}
