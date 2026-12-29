export const CAR_IDS = ["malabar", "bandra", "colaba", "worli"] as const;
export type CarId = (typeof CAR_IDS)[number];

export interface Livery {
  name: string;
  body: string;
  accent: string;
  glow: string;
  /** 0 = matte, 1 = mirror-like clearcoat */
  gloss: number;
}

export interface CarSpec {
  id: CarId;
  name: string;
  tagline: string;
  blurb: string;
  number: number;
  /** m/s */
  topSpeed: number;
  /** m/s^2 at standstill */
  accel: number;
  /** base lateral grip, m/s^2 */
  grip: number;
  /** how quickly the nose answers the wheel, 1/s */
  response: number;
  /** seconds of nitro in a full tank */
  nitroSeconds: number;
  /** fraction added to top speed on nitro */
  nitroBoost: number;
  /** lateral friction while drifting, lower = longer slides */
  driftGrip: number;
  /** nitro refill multiplier while drifting */
  driftCharge: number;
  shape: { nose: number; pods: number; fin: boolean; wing: "deck" | "swan" | "blade" | "twin" };
  /** 0-100, for the garage bars */
  stats: { speed: number; accel: number; handling: number; nitro: number };
  liveries: [Livery, Livery, Livery];
}

export const kmh = (ms: number) => ms * 3.6;

export const CARS: Record<CarId, CarSpec> = {
  malabar: {
    id: "malabar",
    name: "Malabar Apex",
    tagline: "Balanced",
    blurb: "Does everything well and nothing rudely. Start here.",
    number: 26,
    topSpeed: 91,
    accel: 21,
    grip: 25.5,
    response: 8.5,
    nitroSeconds: 3.6,
    nitroBoost: 0.15,
    driftGrip: 2.1,
    driftCharge: 1,
    shape: { nose: 1, pods: 1, fin: true, wing: "deck" },
    stats: { speed: 78, accel: 80, handling: 80, nitro: 70 },
    liveries: [
      { name: "Sunset Orange / Teal", body: "#ff6a1f", accent: "#12b5a6", glow: "#ff8a3c", gloss: 0.9 },
      { name: "Kaali-Peeli", body: "#121212", accent: "#ffc61a", glow: "#ffc61a", gloss: 0.8 },
      { name: "Monsoon Grey", body: "#7c8b94", accent: "#ff6a1f", glow: "#9fd4e8", gloss: 0.7 },
    ],
  },
  bandra: {
    id: "bandra",
    name: "Bandra Bolt",
    tagline: "High top speed",
    blurb: "Built for the long curve of the bay. Brake early for Chowpatty.",
    number: 50,
    topSpeed: 96.5,
    accel: 20,
    grip: 23.4,
    response: 7.4,
    nitroSeconds: 3.2,
    nitroBoost: 0.14,
    driftGrip: 2.3,
    driftCharge: 0.9,
    shape: { nose: 1.12, pods: 0.86, fin: true, wing: "blade" },
    stats: { speed: 97, accel: 74, handling: 64, nitro: 58 },
    liveries: [
      { name: "Electric Blue / Carbon", body: "#1267ff", accent: "#15181d", glow: "#2f8dff", gloss: 1 },
      { name: "Sea Link Silver", body: "#c9d3da", accent: "#1267ff", glow: "#a8d8ff", gloss: 1 },
      { name: "Carter Road Coral", body: "#ff5d62", accent: "#1a1d24", glow: "#ff7f7f", gloss: 0.9 },
    ],
  },
  colaba: {
    id: "colaba",
    name: "Colaba Viper",
    tagline: "Sharp handling",
    blurb: "Turns in like it read your mind. Makes its time in the back streets.",
    number: 5,
    topSpeed: 88,
    accel: 21.5,
    grip: 29,
    response: 10.5,
    nitroSeconds: 3.2,
    nitroBoost: 0.15,
    driftGrip: 2.6,
    driftCharge: 0.9,
    shape: { nose: 0.92, pods: 0.94, fin: false, wing: "swan" },
    stats: { speed: 66, accel: 84, handling: 97, nitro: 58 },
    liveries: [
      { name: "Crimson / Gold", body: "#c4122f", accent: "#e8b23a", glow: "#ff3b4e", gloss: 1 },
      { name: "Causeway Cream", body: "#efe4c8", accent: "#c4122f", glow: "#ffd9a0", gloss: 0.8 },
      { name: "Mango Season", body: "#ffb000", accent: "#1f6b3a", glow: "#ffcf4d", gloss: 0.9 },
    ],
  },
  worli: {
    id: "worli",
    name: "Worli Phantom",
    tagline: "Heavy nitro, long drift",
    blurb: "Slide it to charge it. The biggest tank on the grid.",
    number: 18,
    topSpeed: 89,
    accel: 19.6,
    grip: 24.3,
    response: 8.8,
    nitroSeconds: 5.4,
    nitroBoost: 0.19,
    driftGrip: 1.55,
    driftCharge: 1.5,
    shape: { nose: 1.02, pods: 1.12, fin: true, wing: "twin" },
    stats: { speed: 70, accel: 70, handling: 70, nitro: 98 },
    liveries: [
      { name: "Matte Black / Neon Purple", body: "#17161b", accent: "#a63bff", glow: "#b14dff", gloss: 0.12 },
      { name: "Bioluminescent", body: "#0c2530", accent: "#2dffc4", glow: "#2dffc4", gloss: 0.2 },
      { name: "Holi", body: "#e8257d", accent: "#ffd21f", glow: "#ff4fa3", gloss: 0.5 },
    ],
  },
};

export const CAR_LIST = CAR_IDS.map((id) => CARS[id]);
export const LIVERY_COUNT = 3;
export const isCarId = (v: unknown): v is CarId => typeof v === "string" && (CAR_IDS as readonly string[]).includes(v);
export const isLivery = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < LIVERY_COUNT;
