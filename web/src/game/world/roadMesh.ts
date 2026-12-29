import * as THREE from "three";
import { CELL, COLS, HALF, LATTICE, ROWS, WALL_AT, latticePoint, trackPoint } from "@apex/shared";

const EDGE = WALL_AT + 0.3;
/** Lattice columns plus one flat strip out to each wall */
const LATS = [-EDGE, ...Array.from({ length: COLS + 1 }, (_, j) => j - HALF), EDGE];
/** Rows per mesh, so distant road is culled */
const CHUNK = 90;

const latticeAt = (row: number, l: number) => (Math.abs(l) > HALF ? 0 : LATTICE[(((row % ROWS) + ROWS) % ROWS) * (COLS + 1) + l + HALF]!);

/** How kerby the edge is here: looks a little ahead and behind so kerbs lead into corners. */
function kerb(s: number) {
  let k = 0;
  for (let d = -36; d <= 36; d += 6) k = Math.max(k, Math.abs(trackPoint(s + d).k));
  return k > 1 / 330 ? 1 : 0;
}

interface Corner { x: number; y: number; z: number; tx: number; tz: number; nx: number; nz: number; k: number }

/** The whole circuit in pieces on a 1 m grid. */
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
  const chunks: THREE.BufferGeometry[] = [];
  for (let from = 0; from < ROWS; from += CHUNK) {
    const to = Math.min(ROWS, from + CHUNK);
    const pos: number[] = [];
    const nrm: number[] = [];
    const road: number[] = [];
    const idx: number[] = [];
    for (let i = from; i <= to; i++)
      rows[i]!.forEach((c, j) => {
        pos.push(c.x, c.y, c.z);
        nrm.push(c.nx, 1, c.nz);
        road.push(LATS[j]!, i * CELL, c.k);
      });
    const w = LATS.length;
    for (let i = from; i < to; i++)
      for (let j = 0; j < w - 1; j++) {
        const a = (i - from) * w + j;
        idx.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
      }
    chunks.push(geometry(idx, { position: [pos, 3], normal: [nrm, 3], aRoad: [road, 3] }));
  }
  return chunks;
}

function geometry(idx: number[], attrs: Record<string, [number[], number]>) {
  const g = new THREE.BufferGeometry();
  for (const [k, [data, size]] of Object.entries(attrs)) g.setAttribute(k, new THREE.Float32BufferAttribute(data, size));
  g.setIndex(idx);
  return g;
}
