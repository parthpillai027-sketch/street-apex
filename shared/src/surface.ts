import { TRACK, TRACK_LENGTH, trackPoint, wrapS } from "./track";

/**
 * The road's real shape, in metres above or below y = 0. The mesh and the wheels both read this
 * one function. It is smooth tarmac: a few millimetres of rise and fall, enough to keep a car alive
 * at speed, with nothing to steer round.
 */

/** Lattice: rows along the lap, columns one metre wide from -HALF to +HALF. Beyond that the road is flat. */
export const CELL = TRACK.step / 2;
export const ROWS = TRACK.samples.length * 2;
export const HALF = 11;
export const COLS = HALF * 2;

function hash(x: number, y: number, seed: number) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const ease = (t: number) => t * t * (3 - 2 * t);
/** Value noise, 0..1. period wraps x, so the lap joins up. */
function noise(x: number, y: number, seed: number, period: number) {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const u = ease(x - i);
  const v = ease(y - j);
  const at = (a: number, b: number) => hash(((a % period) + period) % period, b, seed);
  const lo = at(i, j) + (at(i + 1, j) - at(i, j)) * u;
  const hi = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * u;
  return lo + (hi - lo) * v;
}

/** Heights at the lattice corners, COLS + 1 per row: 0 to 10 mm down, fading out at the kerbs. */
export const LATTICE = new Float32Array(ROWS * (COLS + 1));
{
  const waves = Math.round(TRACK_LENGTH / 9);
  for (let i = 0; i < ROWS; i++)
    for (let j = 0; j <= COLS; j++) {
      const l = j - HALF;
      const fade = ease(Math.max(0, Math.min(1, (10.6 - Math.abs(l)) / 1.6)));
      LATTICE[i * (COLS + 1) + j] = -0.01 * noise((i / ROWS) * waves, l / 5 + 50, 5, waves) * fade;
    }
}

/** Height of the road surface in metres at a place on the lap. */
export function roadHeight(s: number, lateral: number): number {
  if (Math.abs(lateral) >= HALF) return 0;
  const f = wrapS(s) / CELL;
  const i = Math.floor(f) % ROWS;
  const u = f - Math.floor(f);
  const j = Math.floor(lateral + HALF);
  const v = lateral + HALF - j;
  const a = i * (COLS + 1) + j;
  const b = ((i + 1) % ROWS) * (COLS + 1) + j;
  const near = LATTICE[a]! + (LATTICE[a + 1]! - LATTICE[a]!) * v;
  const far = LATTICE[b]! + (LATTICE[b + 1]! - LATTICE[b]!) * v;
  return near + (far - near) * u;
}

/** World position of a lattice corner. */
export const latticePoint = (row: number, lateral: number) => trackPoint((((row % ROWS) + ROWS) % ROWS) * CELL, lateral);
