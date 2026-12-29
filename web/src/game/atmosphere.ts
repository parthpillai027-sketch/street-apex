import * as THREE from "three";
import type { TimeOfDay } from "@apex/shared";
import data from "./pbr-data.json";
import { useGame } from "./store";

export interface Atmosphere {
  label: string;
  /** compass bearing of the sun, degrees; the photo is turned to match. Its height comes from the photo. */
  sunAzimuth: number;
  sunElevation: number;
  /**
   * Height the sunlight comes from, degrees. The golden photo's sun is almost on the horizon, which would leave every
   * street in full shade, so the light comes from a late afternoon sun above it.
   */
  lightElevation: number;
  sun: string;
  sunPower: number;
  /** brightness of the sky photo */
  sky: number;
  /** no part of the sky gets brighter than this */
  skyCap?: number;
  /** how much colour is left, 1 = all; eyes see little of it in the dark */
  colour?: number;
  horizon: string;
  /** distant silhouettes */
  haze: string;
  fog: string;
  fogDensity: number;
  hemiSky: string;
  hemiGround: string;
  hemi: number;
  env: number;
  /** 0 = lamps off, 1 = full night */
  lamps: number;
  windows: number;
  /** mains power: 0 puts out everything that glows by itself, from neon and signs to headlights */
  power: number;
  seaDeep: string;
  seaShallow: string;
  exposure: number;
}

export const ATMOSPHERES: Record<TimeOfDay, Atmosphere> = {
  golden: {
    label: "Golden hour", sunElevation: data.skies.golden.elevation, lightElevation: 19, sunAzimuth: -62, sun: "#ffbd78", sunPower: 8.5, sky: 0.62,
    horizon: "#d9b79a", haze: "#8f8a93", fog: "#c2a893", fogDensity: 0.0007,
    hemiSky: "#a9c4ea", hemiGround: "#8a6248", hemi: 0.2, env: 0.72, lamps: 0.22, windows: 0.18, power: 1,
    seaDeep: "#0f3f55", seaShallow: "#2f7f86", exposure: 0.95,
  },
  dusk: {
    label: "Neon dusk", sunElevation: data.skies.dusk.elevation, lightElevation: 12, sunAzimuth: -66, sun: "#ff8a4e", sunPower: 2, sky: 0.19,
    horizon: "#e08a62", haze: "#6a4a68", fog: "#6b4660", fogDensity: 0.00095,
    hemiSky: "#8a6bd0", hemiGround: "#472545", hemi: 0.25, env: 1, lamps: 1, windows: 1, power: 1,
    seaDeep: "#17193f", seaShallow: "#4a3a72", exposure: 1,
  },
  midnight: {
    label: "Midnight", sunElevation: data.skies.midnight.elevation, lightElevation: 24, sunAzimuth: -48, sun: "#a9c0ff", sunPower: 0.8, sky: 0.095,
    horizon: "#26334a", haze: "#1c2436", fog: "#161d30", fogDensity: 0.0011,
    hemiSky: "#5b6cb8", hemiGround: "#1c1428", hemi: 0.25, env: 1, lamps: 1.25, windows: 1.2, power: 1,
    seaDeep: "#050a18", seaShallow: "#12264a", exposure: 1.12,
  },
  // No sun, no moon, no power: the clouds are the only light there is
  overcast: {
    label: "Cloudy night", sunElevation: data.skies.overcast.elevation, lightElevation: 40, sunAzimuth: -48, sun: "#000000", sunPower: 0, sky: 0.26, skyCap: 0.075, colour: 0.4,
    horizon: "#11151c", haze: "#0b0e13", fog: "#10141b", fogDensity: 0.0011,
    hemiSky: "#5d6b80", hemiGround: "#0b0b0e", hemi: 0.03, env: 1.6, lamps: 0, windows: 0, power: 0,
    seaDeep: "#020407", seaShallow: "#070c13", exposure: 1,
  },
};

export const useAtmosphere = () => ATMOSPHERES[useGame((s) => s.timeOfDay)];

export function sunDirection(a: Atmosphere, out = new THREE.Vector3(), elevation = a.sunElevation) {
  const el = THREE.MathUtils.degToRad(elevation);
  const az = THREE.MathUtils.degToRad(a.sunAzimuth);
  // azimuth 0 = north (-z), negative = towards the west (-x)
  return out.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
}

/** Brightness for a painted sign or board: its lamp when there is power, else just enough to make out its shape */
export const signLight = (a: Atmosphere, lit: number) => (a.power ? lit : 0.035);

/** Uniforms shared by every custom shader; one write updates them all. */
export const U = {
  uTime: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  /** where sunlight and shadows come from; same bearing as uSunDir */
  uLight: { value: new THREE.Vector3(0, 1, 0) },
  uSun: { value: new THREE.Color() },
  /** equirectangular HDR photo; turn (in revolutions) lines its sun up with uSunDir */
  uSky: { value: null as THREE.Texture | null },
  uSkyTurn: { value: 0 },
  uSkyGain: { value: 1 },
  uSkyCap: { value: 1e6 },
  uHorizon: { value: new THREE.Color() },
  uFog: { value: new THREE.Color() },
  uFogDensity: { value: 0.001 },
  uLamps: { value: 1 },
  uPower: { value: 1 },
  uSeaDeep: { value: new THREE.Color() },
  uSeaShallow: { value: new THREE.Color() },
};

export function applyAtmosphere(a: Atmosphere) {
  sunDirection(a, U.uSunDir.value);
  sunDirection(a, U.uLight.value, a.lightElevation);
  U.uSun.value.set(a.sun);
  U.uSkyGain.value = a.sky;
  U.uSkyCap.value = a.skyCap ?? 1e6;
  U.uHorizon.value.set(a.horizon);
  U.uFog.value.set(a.fog);
  U.uFogDensity.value = a.fogDensity;
  U.uLamps.value = a.lamps;
  U.uPower.value = a.power;
  U.uSeaDeep.value.set(a.seaDeep);
  U.uSeaShallow.value.set(a.seaShallow);
}
