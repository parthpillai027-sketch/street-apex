import * as THREE from "three";
import type { TimeOfDay } from "@apex/shared";
import { useGame } from "./store";

export interface Atmosphere {
  label: string;
  /** degrees above the horizon, over the sea */
  sunElevation: number;
  sunAzimuth: number;
  sun: string;
  sunPower: number;
  zenith: string;
  mid: string;
  horizon: string;
  fog: string;
  fogDensity: number;
  hemiSky: string;
  hemiGround: string;
  hemi: number;
  env: number;
  /** 0 = lamps off, 1 = full night */
  lamps: number;
  windows: number;
  stars: number;
  seaDeep: string;
  seaShallow: string;
  exposure: number;
}

export const ATMOSPHERES: Record<TimeOfDay, Atmosphere> = {
  golden: {
    label: "Golden hour", sunElevation: 11, sunAzimuth: -62, sun: "#ffc27a", sunPower: 4.2,
    zenith: "#3f74b8", mid: "#f0b183", horizon: "#ffd9a0", fog: "#eab48c", fogDensity: 0.00085,
    hemiSky: "#a9c4ea", hemiGround: "#8a6248", hemi: 0.95, env: 0.75, lamps: 0.22, windows: 0.18, stars: 0,
    seaDeep: "#13536b", seaShallow: "#3f9a9b", exposure: 0.95,
  },
  dusk: {
    label: "Neon dusk", sunElevation: 2.2, sunAzimuth: -66, sun: "#ff8455", sunPower: 1.9,
    zenith: "#1d1a56", mid: "#b03d86", horizon: "#ff8a52", fog: "#7d3a6b", fogDensity: 0.00105,
    hemiSky: "#8a6bd0", hemiGround: "#472545", hemi: 0.75, env: 0.7, lamps: 1, windows: 1, stars: 0.35,
    seaDeep: "#191a4a", seaShallow: "#5a3a86", exposure: 1,
  },
  midnight: {
    label: "Midnight", sunElevation: 34, sunAzimuth: -48, sun: "#9db4ff", sunPower: 0.75,
    zenith: "#04050f", mid: "#121a3e", horizon: "#4a2c5e", fog: "#1d1734", fogDensity: 0.0012,
    hemiSky: "#5b6cb8", hemiGround: "#1c1428", hemi: 0.5, env: 0.55, lamps: 1.25, windows: 1.2, stars: 1,
    seaDeep: "#060a1e", seaShallow: "#16254c", exposure: 1.12,
  },
};

export const useAtmosphere = () => ATMOSPHERES[useGame((s) => s.timeOfDay)];

export function sunDirection(a: Atmosphere, out = new THREE.Vector3()) {
  const el = THREE.MathUtils.degToRad(a.sunElevation);
  const az = THREE.MathUtils.degToRad(a.sunAzimuth);
  // azimuth 0 = north (-z), negative = towards the west (-x)
  return out.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
}

/** Uniforms shared by every custom shader; one write updates them all. */
export const U = {
  uTime: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSun: { value: new THREE.Color() },
  uZenith: { value: new THREE.Color() },
  uMid: { value: new THREE.Color() },
  uHorizon: { value: new THREE.Color() },
  uFog: { value: new THREE.Color() },
  uFogDensity: { value: 0.001 },
  uLamps: { value: 1 },
  uStars: { value: 0 },
  uSeaDeep: { value: new THREE.Color() },
  uSeaShallow: { value: new THREE.Color() },
};

export function applyAtmosphere(a: Atmosphere) {
  sunDirection(a, U.uSunDir.value);
  U.uSun.value.set(a.sun);
  U.uZenith.value.set(a.zenith);
  U.uMid.value.set(a.mid);
  U.uHorizon.value.set(a.horizon);
  U.uFog.value.set(a.fog);
  U.uFogDensity.value = a.fogDensity;
  U.uLamps.value = a.lamps;
  U.uStars.value = a.stars;
  U.uSeaDeep.value.set(a.seaDeep);
  U.uSeaShallow.value.set(a.seaShallow);
}
