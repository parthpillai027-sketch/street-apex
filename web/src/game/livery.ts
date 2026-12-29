import * as THREE from "three";
import type { CarSpec, Livery } from "@apex/shared";
import { canvasTexture } from "./geo";

/*
 * One transparent sheet per livery, laid over the flat part colours by the paint shader.
 * It holds four flat views in car metres: left side, right side, top (nose at the left edge)
 * and rear wing seen from behind.
 */
export const SHEET = 2048;
export const SIDE = { zMax: 3.15, k: 340, h: 408 };
export const TOP = { row: 816, half: 1 };
export const REAR = { row: 1520, half: 0.65, y0: 0.5, k: SHEET / 2 / 1.3, h: 433 };

const CREAM = "#fff3dc";
const INK = "#14121a";
const luma = (hex: string) => {
  const c = new THREE.Color(hex);
  return 0.3 * c.r + 0.59 * c.g + 0.11 * c.b;
};
const inkOn = (hex: string) => (luma(hex) > 0.3 ? INK : CREAM);

type Ctx = CanvasRenderingContext2D;
const LATIN = (px: number, weight = 800) => `italic ${weight} ${px}px "Saira Variable", sans-serif`;
const DEVA = (px: number) => `${px}px "Yatra One", sans-serif`;

/** Text centred on a point, squeezed to fit `w`. */
function label(c: Ctx, text: string, x: number, y: number, h: number, w: number, fill: string, turn = 0) {
  c.save();
  c.translate(x, y);
  c.rotate(turn);
  c.font = /[\u0900-\u097f]/.test(text) ? DEVA(h * 1.15) : LATIN(h * 1.38);
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = fill;
  c.fillText(text, 0, h * 0.06, w);
  c.restore();
}

function roundel(c: Ctx, n: number, x: number, y: number, r: number, bg: string, turn = 0) {
  c.fillStyle = bg;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
  label(c, String(n), x, y, r * 1.12, r * 1.6, inkOn(bg), turn);
}

const SPONSORS: Record<CarSpec["id"], [string, string, string]> = {
  malabar: ["CUTTING CHAI", "VADA PAV", "MONSOON OIL"],
  bandra: ["SEA LINK", "BUN MASKA", "LOCAL 9:02"],
  colaba: ["CAUSEWAY", "KULFI CO.", "DOUBLE DECKER"],
  worli: ["NIGHT TIDE", "KOLI NETS", "DABBA EXPRESS"],
};

function drawSide(c: Ctx, spec: CarSpec, l: Livery, left: boolean, tip: number) {
  const row = left ? 0 : SIDE.h;
  const k = SIDE.k;
  const X = (z: number) => (left ? SIDE.zMax - z : z + SHEET / k - SIDE.zMax) * k;
  const Y = (y: number) => row + SIDE.h - y * k;
  const to = (pts: [number, number][]) => {
    c.beginPath();
    pts.forEach(([z, y], i) => (i ? c.lineTo(X(z), Y(y)) : c.moveTo(X(z), Y(y))));
  };
  /** Ribbon following a curve from nose to tail. */
  const ribbon = (y: (z: number) => number, wide: (z: number) => number, z0: number, z1: number, fill: string) => {
    const zs = Array.from({ length: 41 }, (_, i) => z0 + ((z1 - z0) * i) / 40);
    to([...zs.map((z): [number, number] => [z, y(z) + wide(z) / 2]), ...zs.reverse().map((z): [number, number] => [z, y(z) - wide(z) / 2])]);
    c.fillStyle = fill;
    c.fill();
  };
  c.save();
  c.beginPath();
  c.rect(0, row, SHEET, SIDE.h);
  c.clip();
  const ink = inkOn(l.body);

  if (spec.id === "malabar") {
    // A breaking wave, rolling back off the nose
    const crest = (z: number) => 0.36 + 0.1 * Math.sin((z + 0.35) * 1.9);
    ribbon((z) => crest(z) - 0.15, () => 0.3, 1.75, -2.05, l.accent);
    ribbon((z) => crest(z) + 0.02, () => 0.022, 1.75, -2.05, CREAM);
    ribbon((z) => crest(z) + 0.06, () => 0.011, 1.5, -2.05, l.accent);
  } else if (spec.id === "bandra") {
    // Cable stays of the Sea Link
    c.fillStyle = l.accent;
    for (let i = 0; i < 9; i++) {
      const z = 0.15 - i * 0.235;
      const w = 0.03 + i * 0.019;
      to([[z, 0.05], [z - w, 0.05], [z - w - 0.42, 1.1], [z - 0.42, 1.1]]);
      c.fill();
    }
    ribbon(() => 0.27, () => 0.02, 1.75, -2, CREAM);
  } else if (spec.id === "colaba") {
    // Twin coachlines with a filled lower flank
    ribbon((z) => 0.18 + 0.02 * z, () => 0.2, 1.7, -2.05, l.accent);
    ribbon((z) => 0.32 + 0.02 * z, () => 0.02, 1.7, -2.05, l.accent);
    ribbon((z) => 0.665 - 0.02 * z, () => 0.03, 0.3, -1.95, l.accent);
    ribbon((z) => 0.715 - 0.02 * z, () => 0.012, 0.3, -1.95, l.accent);
  } else {
    // Contour lines, like a chart of the bay at night
    for (let i = 0; i < 9; i++)
      ribbon((z) => 0.2 + i * 0.095 + 0.035 * Math.sin(z * 2.6 + i * 0.75) + 0.02 * Math.sin(z * 6.1 - i), () => (i % 3 ? 0.007 : 0.016), 1.7, -2.05, l.accent);
  }

  // Panel gaps, fasteners and cooling louvres
  c.strokeStyle = "rgba(0,0,0,.5)";
  c.lineWidth = 2;
  for (const pts of [[[-0.62, 0.55], [-0.66, 1.1]], [[-1.62, 0.4], [-1.68, 1.0]], [[1.72, 0.3], [1.72, 0.62]], [[0.84, 0.2], [0.8, 0.62]], [[-0.62, 0.6], [-1.95, 0.52]]] as [number, number][][]) {
    to(pts);
    c.stroke();
  }
  c.fillStyle = "rgba(0,0,0,.55)";
  for (let i = 0; i < 7; i++) c.fillRect(X(-0.7 - i * 0.19) - 2, Y(0.565 - i * 0.012) - 2, 4, 4);
  c.fillStyle = "rgba(4,4,8,.85)";
  for (let i = 0; i < 6; i++) {
    const z = -0.72 - i * 0.055;
    to([[z, 0.655], [z - 0.02, 0.655], [z - 0.045, 0.73], [z - 0.025, 0.73]]);
    c.fill();
  }

  roundel(c, spec.number, X(-1.28), Y(0.8), 0.105 * k, spec.id === "worli" ? l.accent : CREAM);
  const [a, b, d] = SPONSORS[spec.id];
  const plateName = (text: string, z: number, y: number, h: number, w: number, fill: string, bg?: string) => {
    if (bg) {
      c.fillStyle = bg;
      c.beginPath();
      c.roundRect(X(z) - (w * k) / 2, Y(y) - h * k * 0.85, w * k, h * k * 1.7, 5);
      c.fill();
    }
    label(c, text, X(z), Y(y), h * k, w * k * 0.9, fill);
  };
  plateName(spec.name.split(" ")[0]!.toUpperCase(), -0.12, 0.49, 0.115, 0.8, ink, spec.id === "worli" ? l.body : undefined);
  plateName(a, 1.12, 0.53, 0.045, 0.38, ink, spec.id === "worli" ? l.body : undefined);
  plateName(d, 0.2, 0.655, 0.032, 0.36, ink);
  plateName(b, tip - 0.5, 0.235, 0.075, 0.38, ink);
  // Rear endplate
  plateName("मुंबई", -2.42, 0.71, 0.095, 0.36, inkOn(l.accent));

  // Road film thrown up from the tyres
  const g = c.createLinearGradient(0, Y(0.3), 0, Y(0.06));
  g.addColorStop(0, "rgba(28,22,20,0)");
  g.addColorStop(1, "rgba(28,22,20,.55)");
  c.fillStyle = g;
  c.fillRect(X(left ? 1.5 : -1.9), Y(0.3), 3.4 * k, 0.3 * k);
  c.restore();
}

function drawTop(c: Ctx, spec: CarSpec, l: Livery, tip: number) {
  const k = SIDE.k;
  const X = (z: number) => (SIDE.zMax - z) * k;
  const Y = (x: number) => TOP.row + (x + TOP.half) * k;
  const strip = (x: number, w: number, z0: number, z1: number, fill: string) => {
    c.fillStyle = fill;
    c.fillRect(X(z0), Y(x - w / 2), (z0 - z1) * k, w * k);
  };
  if (spec.id === "colaba") for (const x of [-0.055, 0.055]) strip(x, 0.045, 1.76, -2.1, l.accent);
  else if (spec.id === "malabar") strip(0, 0.075, 1.76, -2.1, CREAM), strip(0, 0.045, 1.76, -2.1, l.accent);
  else if (spec.id === "bandra") for (let i = 0; i < 8; i++) strip(0, 0.05 + i * 0.012, 1.7 - i * 0.12, 1.65 - i * 0.12, l.accent);
  else for (const x of [-0.1, 0, 0.1]) strip(x, x ? 0.008 : 0.02, 1.76, -2.1, l.accent);
  // Sidepod shoulders
  for (const s of [1, -1]) {
    strip(s * 0.62, 0.014, 0.5, -0.9, spec.id === "worli" || spec.id === "bandra" ? l.accent : CREAM);
    c.fillStyle = "rgba(4,4,8,.8)";
    for (let i = 0; i < 7; i++) c.fillRect(X(-0.3 - i * 0.07), Y(s * 0.46) - 0.075 * k, 0.026 * k, 0.15 * k);
  }
  c.fillStyle = "rgba(0,0,0,.5)";
  for (const z of [1.72, 0.82]) c.fillRect(X(z), Y(-0.4), 2, 0.8 * k);
  // Read from the front, so the letters stand towards the tail
  const q = Math.PI / 2;
  roundel(c, spec.number, X(tip - 0.62), Y(0), 0.092 * k, inkOn(l.accent) === INK ? INK : CREAM, q);
  const ink = inkOn(l.accent);
  for (const s of [1, -1]) label(c, s > 0 ? SPONSORS[spec.id][1] : "आमची मुंबई", X(tip - 0.475), Y(s * 0.47), 0.078 * k, 0.4 * k, ink, q);
}

function drawRear(c: Ctx, spec: CarSpec, l: Livery) {
  const Y = (y: number) => REAR.row + REAR.h - (y - REAR.y0) * REAR.k;
  label(c, spec.id === "worli" ? "आमची मुंबई" : "AAMCHI MUMBAI", SHEET / 4, Y(0.882), 0.092 * REAR.k, 0.76 * REAR.k, inkOn(l.accent));
}

const sheets = new Map<string, THREE.CanvasTexture>();
export function liverySheet(spec: CarSpec, l: Livery) {
  const key = `${spec.id}-${l.name}`;
  let t = sheets.get(key);
  if (t) {
    sheets.delete(key);
    sheets.set(key, t);
    return t;
  }
  const tip = 1.76 + 1.18 * spec.shape.nose;
  let ctx: Ctx;
  const paint = () => {
    ctx.clearRect(0, 0, SHEET, SHEET);
    drawSide(ctx, spec, l, true, tip);
    drawSide(ctx, spec, l, false, tip);
    drawTop(ctx, spec, l, tip);
    drawRear(ctx, spec, l);
  };
  t = canvasTexture(SHEET, SHEET, (c) => {
    ctx = c;
    paint();
  });
  sheets.set(key, t);
  // About 22 MB each on the GPU. Drop the least recent; one still on screen simply uploads again.
  if (sheets.size > 6) {
    const [oldest, old] = sheets.entries().next().value!;
    sheets.delete(oldest);
    old.dispose();
  }
  const done = t;
  void Promise.all([document.fonts.load('80px "Yatra One"', "मुंबई Aa"), document.fonts.load('italic 800 80px "Saira Variable"')]).then(() => {
    paint();
    done.needsUpdate = true;
  }, () => {});
  return t;
}

let tyre: THREE.CanvasTexture | null = null;
/** Outer face of a tyre, 0.72 m across, lettering clear of the rim. */
export function tyreSheet() {
  if (tyre) return tyre;
  const n = 1024;
  let ctx: Ctx;
  const paint = () => {
    const c = ctx;
    const R = (m: number) => (m / 0.72) * n;
    c.clearRect(0, 0, n, n);
    c.save();
    c.translate(n / 2, n / 2);
    c.strokeStyle = "#ffc61a";
    c.lineWidth = R(0.011);
    for (const a of [0, Math.PI]) {
      c.beginPath();
      c.arc(0, 0, R(0.325), a - 0.95, a + 0.95);
      c.stroke();
    }
    c.strokeStyle = "rgba(150,150,160,.35)";
    c.lineWidth = 2;
    for (const r of [0.262, 0.336]) {
      c.beginPath();
      c.arc(0, 0, R(r), 0, Math.PI * 2);
      c.stroke();
    }
    c.textAlign = "center";
    c.textBaseline = "middle";
    const around = (text: string, mid: number, px: number, r: number, gap: number, fill: string) => {
      c.font = LATIN(px);
      c.fillStyle = fill;
      [...text].forEach((ch, i) => {
        c.save();
        c.rotate(mid + (i - (text.length - 1) / 2) * gap);
        c.translate(0, -R(r));
        c.fillText(ch, 0, 0);
        c.restore();
      });
    };
    for (const a of [0, Math.PI]) around("BOMBAY RUBBER", a, 60, 0.299, 0.135, "#ffc61a");
    for (const a of [Math.PI / 2, -Math.PI / 2]) around("305/720 R18", a, 26, 0.297, 0.062, "#c9c9d2");
    c.restore();
  };
  tyre = canvasTexture(n, n, (c) => {
    ctx = c;
    paint();
  });
  const done = tyre;
  void document.fonts.load('italic 800 60px "Saira Variable"').then(() => {
    paint();
    done.needsUpdate = true;
  }, () => {});
  return tyre;
}

let weave: THREE.CanvasTexture | null = null;
/** 2x2 twill: brightness in r, 128 is neutral. */
export function weaveSheet() {
  if (weave) return weave;
  const cell = 32;
  weave = canvasTexture(cell * 4, cell * 4, (c) => {
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 4; x++) {
        const warp = (x + y) % 4 < 2;
        const g = warp ? c.createLinearGradient(x * cell, 0, (x + 1) * cell, 0) : c.createLinearGradient(0, y * cell, 0, (y + 1) * cell);
        const [lo, hi] = warp ? [120, 215] : [45, 110];
        g.addColorStop(0, `rgb(${lo},0,0)`);
        g.addColorStop(0.5, `rgb(${hi},0,0)`);
        g.addColorStop(1, `rgb(${lo},0,0)`);
        c.fillStyle = g;
        c.fillRect(x * cell, y * cell, cell, cell);
      }
  }, false);
  weave.wrapS = weave.wrapT = THREE.RepeatWrapping;
  return weave;
}
