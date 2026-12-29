import * as THREE from "three";
import { U } from "../atmosphere";

/**
 * Contact shadows. For every kind of object the ground beneath it is worked out once from the model itself:
 * how much of the sky each spot loses to the surfaces hanging over it. Tyres and feet come out dark and tight,
 * a car's belly wide and soft. All of them share one texture, so one draw call covers the street.
 */

const TILE = 96;
const COLS = 8;
const ROWS = 4;

export interface Print {
  tile: number;
  /** ground covered by the tile, metres, centred on x, z of the model */
  w: number;
  l: number;
  x: number;
  z: number;
}

const sheet = new Uint8Array(TILE * COLS * TILE * ROWS);
let texture: THREE.DataTexture | null = null;
let used = 0;
const map = () => {
  if (texture) return texture;
  texture = new THREE.DataTexture(sheet, TILE * COLS, TILE * ROWS, THREE.RedFormat);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
};

/** Lowest surface above each cell, by dropping the triangles onto a grid */
function undersides(geometries: THREE.BufferGeometry[], b: THREE.Box3, m: number, n: number) {
  const low = new Float32Array(TILE * TILE).fill(Infinity);
  const cw = (b.max.x - b.min.x + 2 * m) / n;
  const cl = (b.max.z - b.min.z + 2 * m) / n;
  const [ox, oz] = [b.min.x - m, b.min.z - m];
  const v = [0, 1, 2].map(() => new THREE.Vector3());
  for (const g of geometries) {
    const p = g.getAttribute("position");
    const count = g.index ? g.index.count : p.count;
    for (let t = 0; t < count; t += 3) {
      for (let k = 0; k < 3; k++) {
        v[k]!.fromBufferAttribute(p, g.index ? g.index.getX(t + k) : t + k);
        v[k]!.x = (v[k]!.x - ox) / cw - 0.5;
        v[k]!.z = (v[k]!.z - oz) / cl - 0.5;
      }
      const [a, c, d] = v as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
      const put = (i: number, j: number, y: number) => {
        if (i >= 0 && j >= 0 && i < n && j < n && y < low[j * n + i]!) low[j * n + i] = Math.max(0, y);
      };
      for (const q of v) put(Math.round(q.x), Math.round(q.z), q.y);
      const area = (c.x - a.x) * (d.z - a.z) - (d.x - a.x) * (c.z - a.z);
      if (Math.abs(area) < 1e-6) continue;
      for (let j = Math.max(0, Math.ceil(Math.min(a.z, c.z, d.z))); j <= Math.min(n - 1, Math.max(a.z, c.z, d.z)); j++)
        for (let i = Math.max(0, Math.ceil(Math.min(a.x, c.x, d.x))); i <= Math.min(n - 1, Math.max(a.x, c.x, d.x)); i++) {
          const s = ((i - a.x) * (d.z - a.z) - (d.x - a.x) * (j - a.z)) / area;
          const u = ((c.x - a.x) * (j - a.z) - (i - a.x) * (c.z - a.z)) / area;
          if (s >= 0 && u >= 0 && s + u <= 1) put(i, j, a.y + s * (c.y - a.y) + u * (d.y - a.y));
        }
    }
  }
  return { low, cw, cl, ox, oz };
}

const done = new Map<string, Print>();
/** Baked once per name */
export function print(name: string, ...geometries: THREE.BufferGeometry[]): Print {
  let p = done.get(name);
  if (!p) done.set(name, (p = bake(geometries)));
  return p;
}

function bake(geometries: THREE.BufferGeometry[]): Print {
  const b = new THREE.Box3();
  for (const g of geometries) {
    g.computeBoundingBox();
    b.union(g.boundingBox!);
  }
  const margin = 0.7;
  const n = TILE;
  const { low, cw, cl, ox, oz } = undersides(geometries, b, margin, n);
  const tile = used++;
  if (tile >= COLS * ROWS) throw new Error("contact shadow sheet is full");
  const [tx, ty] = [(tile % COLS) * TILE, Math.floor(tile / COLS) * TILE];
  const [ri, rj] = [Math.ceil(1.1 / cw), Math.ceil(1.1 / cl)];
  // Share of the sky a level patch at height y hides from a spot r away
  const reach = Math.hypot(cw, cl) * 0.35;
  const dark = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const y = low[j * n + i]!;
    // Higher than a person's waist it no longer reads as contact; the sun map handles it
    if (y > 1.1) continue;
    const h2 = Math.max(y, reach, 0.05) ** 2;
    const k = (h2 * cw * cl) / Math.PI;
    for (let dj = Math.max(-rj, -j); dj <= Math.min(rj, n - 1 - j); dj++) for (let di = Math.max(-ri, -i); di <= Math.min(ri, n - 1 - i); di++) {
      const q = h2 + (di * cw) ** 2 + (dj * cl) ** 2;
      dark[(j + dj) * n + i + di]! += k / (q * q);
    }
  }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const rim = Math.min(1, (Math.min(i, n - 1 - i) * cw) / 0.3, (Math.min(j, n - 1 - j) * cl) / 0.3);
    sheet[(ty + j) * TILE * COLS + tx + i] = 255 * Math.min(1, dark[j * n + i]!) * rim;
  }
  if (texture) texture.needsUpdate = true;
  return { tile, w: n * cw, l: n * cl, x: ox + (n * cw) / 2, z: oz + (n * cl) / 2 };
}

/** Where a wall meets the pavement: darkest at the foot, gone 1.6 m out. Runs along x, the wall at z = 0. */
export function wallPrint(): Print {
  const old = done.get("wall");
  if (old) return old;
  const tile = used++;
  const [tx, ty] = [(tile % COLS) * TILE, Math.floor(tile / COLS) * TILE];
  for (let j = 0; j < TILE; j++) for (let i = 0; i < TILE; i++) {
    const z = (j / (TILE - 1)) * 1.6;
    sheet[(ty + j) * TILE * COLS + tx + i] = 255 * 0.62 * Math.exp(-z / 0.42) * Math.min(1, (1.6 - z) / 0.5);
  }
  const p = { tile, w: 1, l: 1.6, x: 0, z: 0.8 };
  done.set("wall", p);
  return p;
}

export const quad = () => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

const vertex = /* glsl */ `
  #ifdef USE_INSTANCING
    attribute vec3 aVary;
  #else
    uniform vec3 aVary;
  #endif
  uniform float uFogDensity; varying vec2 vTile; varying float vK;
  void main(){
    vec4 w=vec4(position,1.);
    #ifdef USE_INSTANCING
      w=instanceMatrix*w;
    #endif
    w=modelMatrix*w; float d=distance(cameraPosition,w.xyz);
    // Half a texel in from the edge of the tile, so neighbours never bleed in
    vec2 t=mix(vec2(.5/${TILE}.),vec2(1.-.5/${TILE}.),position.xz+.5);
    vTile=(vec2(mod(aVary.x,${COLS}.),floor(aVary.x/${COLS}.))+t)/vec2(${COLS}.,${ROWS}.);
    vK=aVary.y*(1.-smoothstep(aVary.z*.7,aVary.z,d))*exp(-pow(uFogDensity*d,2.));
    // Lifted towards the eye, never through a tyre: just enough to win against the ground it lies on
    w.xyz+=normalize(cameraPosition-w.xyz)*min(.004+d*.0015,.12);
    gl_Position=projectionMatrix*viewMatrix*w;
  }`;
const fragment = /* glsl */ `uniform sampler2D uSheet; varying vec2 vTile; varying float vK;
  void main(){ gl_FragColor=vec4(0.,0.,0.,texture2D(uSheet,vTile).r*vK); }`;

/** Drawn over the ground and under everything transparent */
export const contactMaterial = (single?: Print) => new THREE.ShaderMaterial({
  uniforms: { uSheet: { value: map() }, uFogDensity: U.uFogDensity, aVary: { value: new THREE.Vector3(single?.tile ?? 0, 0.95, 120) } },
  vertexShader: vertex, fragmentShader: fragment, transparent: true, depthWrite: false, toneMapped: false,
  // The side streets are pulled forward themselves; this has to win against them too
  polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8,
});
