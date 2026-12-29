import * as THREE from "three";
import {
  CELL, COLS, DAMAGE, HALF, LATTICE, MAPS, MAP_SIZE, OWNER, ROWS, TRACK_LENGTH, WALL_AT, damageMaps, damageUV, latticePoint, roadHeight, trackPoint,
} from "@apex/shared";

const EDGE = WALL_AT + 0.3;
/** Lattice columns plus one flat strip out to each wall */
const LATS = [-EDGE, ...Array.from({ length: COLS + 1 }, (_, j) => j - HALF), EDGE];
/** Rows per mesh, so distant road is culled */
const CHUNK = 90;
/** Vertices per metre inside damaged cells */
const FINE = { pothole: 16, crazing: 9, crack: 9, patch: 9 };

const latticeAt = (row: number, l: number) => (Math.abs(l) > HALF ? 0 : LATTICE[(((row % ROWS) + ROWS) % ROWS) * (COLS + 1) + l + HALF]!);

/** How kerby the edge is here: looks a little ahead and behind so kerbs lead into corners. */
function kerb(s: number) {
  let k = 0;
  for (let d = -36; d <= 36; d += 6) k = Math.max(k, Math.abs(trackPoint(s + d).k));
  return k > 1 / 330 ? 1 : 0;
}

interface Corner { x: number; y: number; z: number; tx: number; tz: number; nx: number; nz: number; k: number }

/** The whole circuit in pieces: a 1 m grid for sound road, and finely cut cells wherever it is broken. */
export function roadChunks() {
  const row = (i: number): Corner[] => {
    const p = latticePoint(i, 0);
    const k = kerb(i * CELL);
    return LATS.map((l) => {
      const ds = Math.abs(l) > HALF ? 0 : (latticeAt(i + 1, l) - latticeAt(i - 1, l)) / (2 * CELL);
      const dl = Math.abs(l) >= HALF ? 0 : (latticeAt(i, l + 1) - latticeAt(i, l - 1)) / 2;
      return { x: p.x + p.tz * l, y: latticeAt(i, l), z: p.z - p.tx * l, tx: p.tx, tz: p.tz, nx: -p.tx * ds - p.tz * dl, nz: -p.tz * ds + p.tx * dl, k };
    });
  };
  const rows = Array.from({ length: ROWS + 1 }, (_, i) => row(i));
  const chunks: { sound: THREE.BufferGeometry; broken: THREE.BufferGeometry | null }[] = [];
  for (let from = 0; from < ROWS; from += CHUNK) {
    const to = Math.min(ROWS, from + CHUNK);
    const pos: number[] = [];
    const nrm: number[] = [];
    const road: number[] = [];
    const idx: number[] = [];
    const B = { pos: [] as number[], nrm: [] as number[], road: [] as number[], hole: [] as number[], map: [] as number[], dir: [] as number[], idx: [] as number[] };
    for (let i = from; i <= to; i++)
      rows[i]!.forEach((c, j) => {
        pos.push(c.x, c.y, c.z);
        nrm.push(c.nx, 1, c.nz);
        road.push(LATS[j]!, i * CELL, c.k);
      });
    const w = LATS.length;
    for (let i = from; i < to; i++)
      for (let j = 0; j < w - 1; j++) {
        const owner = j > 0 && j <= COLS ? OWNER[i * COLS + j - 1]! : -1;
        if (owner >= 0) {
          brokenCell(B, rows[i]!, rows[i + 1]!, i, j, owner);
          continue;
        }
        const a = (i - from) * w + j;
        idx.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
      }
    chunks.push({ sound: geometry(idx, { position: [pos, 3], normal: [nrm, 3], aRoad: [road, 3] }), broken: B.idx.length ? geometry(B.idx, { position: [B.pos, 3], normal: [B.nrm, 3], aRoad: [B.road, 3], aHole: [B.hole, 4], aMap: [B.map, 4], aDir: [B.dir, 2] }) : null });
  }
  return chunks;
}

function geometry(idx: number[], attrs: Record<string, [number[], number]>) {
  const g = new THREE.BufferGeometry();
  for (const [k, [data, size]] of Object.entries(attrs)) g.setAttribute(k, new THREE.Float32BufferAttribute(data, size));
  g.setIndex(idx);
  return g;
}

function brokenCell(B: Record<"pos" | "nrm" | "road" | "hole" | "map" | "dir" | "idx", number[]>, near: Corner[], far: Corner[], i: number, j: number, owner: number) {
  const d = DAMAGE[owner]!;
  const n = FINE[d.type];
  const [a, b, c, e] = [near[j]!, near[j + 1]!, far[j]!, far[j + 1]!];
  const base = B.pos.length / 3;
  const cos = Math.cos(d.turn);
  const sin = Math.sin(d.turn);
  for (let p = 0; p <= n; p++)
    for (let q = 0; q <= n; q++) {
      const u = p / n;
      const v = q / n;
      // Straight lines between the corners, so the edges meet the coarse grid exactly
      const mix = (k: keyof Corner) => (a[k] * (1 - v) + b[k] * v) * (1 - u) + (c[k] * (1 - v) + e[k] * v) * u;
      const s = (i + u) * CELL;
      const l = LATS[j]! + v;
      // Rim vertices belong to two cells; damage is always zero there unless the neighbour shares it
      const inside = Math.min(TRACK_LENGTH - 1e-6, i * CELL + Math.min(u, 0.99999) * CELL);
      B.pos.push(mix("x"), roadHeight(inside, LATS[j]! + Math.min(v, 0.99999)), mix("z"));
      B.nrm.push(mix("nx"), 1, mix("nz"));
      B.road.push(l, s, mix("k"));
      const [mu, mv] = damageUV(d, s, l);
      B.hole.push(mu, mv, d.layer, d.depth);
      B.map.push(cos / d.hu, sin / d.hu, -sin / d.hv, cos / d.hv);
      B.dir.push(mix("tx"), mix("tz"));
      if (p < n && q < n) {
        const o = base + p * (n + 1) + q;
        B.idx.push(o, o + n + 1, o + 1, o + 1, o + n + 1, o + n + 2);
      }
    }
}

let texture: THREE.DataArrayTexture | null = null;
/** The height maps for the shader: height, slope along u and v (per unit of -1..1), and openness to the sky. */
export function damageTexture() {
  if (texture) return texture;
  const N = MAP_SIZE;
  const src = damageMaps();
  const out = new Uint16Array(MAPS * N * N * 4);
  const half = THREE.DataUtils.toHalfFloat;
  for (let m = 0; m < MAPS; m++) {
    const at = (i: number, j: number) => src[(m * N + Math.max(0, Math.min(N - 1, j))) * N + Math.max(0, Math.min(N - 1, i))]!;
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const h = at(i, j);
        // How far the surroundings stand above this point, near and wide
        let over = 0;
        for (const r of [4, 10, 20]) for (const [x, y] of [[1, 0], [0.7, 0.7], [0, 1], [-0.7, 0.7], [-1, 0], [-0.7, -0.7], [0, -1], [0.7, -0.7]] as const) over += Math.max(0, at(i + Math.round(x * r), j + Math.round(y * r)) - h) * (6 / (r + 6));
        const o = ((m * N + j) * N + i) * 4;
        out[o] = half(h);
        out[o + 1] = half(((at(i + 1, j) - at(i - 1, j)) * N) / 4);
        out[o + 2] = half(((at(i, j + 1) - at(i, j - 1)) * N) / 4);
        out[o + 3] = half(Math.max(0.22, 1 - over / 9));
      }
  }
  texture = new THREE.DataArrayTexture(out, N, N, MAPS);
  texture.format = THREE.RGBAFormat;
  texture.type = THREE.HalfFloatType;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}
