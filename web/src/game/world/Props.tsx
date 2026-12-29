"use client";
import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { OBSTACLES, TRACK_LENGTH, trackPoint } from "@apex/shared";
import { U, useAtmosphere } from "../atmosphere";
import { chrome, surface, withSurface } from "../pbr";
import { Instances } from "../Instances";
import { box, canvasTexture, merge, rng, rod, tinted, type Place } from "../geo";
import { COAST, METRO, clearance, inRange } from "./layout";
import { rt } from "../runtime";

const LEFT = 1;
const at = (s: number, lateral: number, turn = 0): Place => {
  const p = trackPoint(s, lateral);
  return { x: p.x, z: p.z, ry: p.heading + turn };
};

/** The Queen's Necklace: lamps down both sides, each with a halo, a light cone and a pool on the road. */
export function Lamps() {
  const a = useAtmosphere();
  const places = useMemo(() => {
    const out: Place[] = [];
    for (let s = 14; s < TRACK_LENGTH; s += 30) {
      if (inRange(s, METRO)) continue;
      out.push(at(s, 14.6, Math.PI / 2 * -LEFT));
      if (!inRange(s, COAST)) out.push(at(s + 15, -14.6, Math.PI / 2));
      else out.push(at(s + 15, -17, Math.PI / 2));
    }
    return out;
  }, []);
  // Local frame: arm reaches along +z, over the road.
  const pole = useMemo(() => merge([
    rod([0, 0, 0], [0, 8.2, 0], 0.13, 0.08, "#3b3a40", 8), box(0.5, 0.5, 0.5, 0, 0.25, 0, "#4b484e"),
    rod([0, 8.1, 0], [0, 9, 1.4], 0.07, 0.06, "#3b3a40"), rod([0, 9, 1.4], [0, 9.05, 3], 0.06, 0.05, "#3b3a40"),
    box(0.42, 0.12, 1.05, 0, 9.06, 3.2, "#2a292e"), tinted(new THREE.TorusGeometry(0.34, 0.035, 6, 14).translate(0, 7.6, 0), "#3b3a40"),
  ]), []);
  const bulb = useMemo(() => box(0.34, 0.05, 0.9, 0, 8.98, 3.2), []);
  const mats = useMemo(() => {
    const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false } as const;
    const soft = canvasTexture(128, 128, (c) => {
      const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, "#fff");
      g.addColorStop(0.18, "rgba(255,255,255,.42)");
      g.addColorStop(0.5, "rgba(255,255,255,.1)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      c.fillStyle = g;
      c.fillRect(0, 0, 128, 128);
    });
    return {
      pole: surface("steel", { bump: 0.6 }),
      bulb: new THREE.MeshBasicMaterial({ toneMapped: false }),
      pool: new THREE.MeshBasicMaterial({ map: soft, ...additive }),
      halo: new THREE.PointsMaterial({ map: soft, size: 6.4, ...additive }),
      cone: new THREE.ShaderMaterial({
        uniforms: { uLamps: U.uLamps, uFogDensity: U.uFogDensity },
        ...additive,
        side: THREE.DoubleSide,
        vertexShader: `varying float vH; varying vec3 vN,vV; varying float vD; void main(){ vH=position.y; vec4 mv=modelViewMatrix*instanceMatrix*vec4(position,1.); vD=-mv.z; vN=normalize(normalMatrix*mat3(instanceMatrix)*normal); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }`,
        fragmentShader: `uniform float uLamps; varying float vH; varying vec3 vN,vV; varying float vD; void main(){ float e=pow(abs(dot(vN,vV)),2.2); float a=e*smoothstep(0.,9.,vH)*.16*uLamps*smoothstep(4.,16.,vD)*(1.-smoothstep(120.,260.,vD)); gl_FragColor=vec4(vec3(1.,.76,.42)*a,a); }`,
      }),
    };
  }, []);
  useEffect(() => {
    mats.bulb.color.set("#ffd08a").multiplyScalar(0.8 + 4.2 * a.lamps);
    mats.pool.color.set("#ffab55").multiplyScalar(0.95 * a.lamps * a.lamps);
    mats.halo.color.set("#ffb765").multiplyScalar(2.3 * a.lamps * a.lamps);
  }, [a, mats]);
  const heads = useMemo(() => {
    const p: number[] = [];
    for (const l of places) p.push(l.x + Math.sin(l.ry!) * 3.2, 8.95, l.z + Math.cos(l.ry!) * 3.2);
    return new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  }, [places]);
  const pool = useMemo(() => tinted(new THREE.PlaneGeometry(19, 19).rotateX(-Math.PI / 2).translate(0, 0.04, 5)), []);
  const cone = useMemo(() => new THREE.CylinderGeometry(0.3, 5, 9, 20, 1, true).translate(0, 4.5, 3.4), []);
  return (
    <>
      <Instances geometry={pole} material={mats.pole} places={places} castShadow />
      <Instances geometry={bulb} material={mats.bulb} places={places} />
      <Instances geometry={pool} material={mats.pool} places={places} layer={1} />
      <Instances geometry={cone} material={mats.cone} places={places} layer={1} />
      <points geometry={heads} material={mats.halo} />
    </>
  );
}

const SWAY = {
  uniforms: { uTime: U.uTime },
  head: "uniform float uTime;",
  body: `{ float ph=instanceMatrix[3].x*.13+instanceMatrix[3].z*.09; float k=max(position.y-5.,0.)*.035; float r=length(position.xz-vec2(1.5,0.));
    transformed.x+=sin(uTime*1.3+ph)*k; transformed.z+=cos(uTime*1.05+ph)*k*.7; transformed.y+=sin(uTime*2.3+ph+position.x*1.7)*r*step(8.,position.y)*.035; }`,
};

/** Coconut palms on the coastal median, plus a few inland. */
export function Palms() {
  const geo = useMemo(() => {
    const trunk: THREE.BufferGeometry[] = [];
    const parts: THREE.BufferGeometry[] = [];
    let px = 0;
    let py = 0;
    for (let i = 0; i < 8; i++) {
      const nx = 1.5 * ((i + 1) / 8) ** 2;
      const ny = ((i + 1) / 8) * 9;
      trunk.push(rod([px, py, 0], [nx, ny, 0], 0.27 - i * 0.017, 0.24 - i * 0.017, i % 2 ? "#6f5a4a" : "#7d6654", 7));
      px = nx;
      py = ny;
    }
    const pos: number[] = [];
    const col: number[] = [];
    const r = rng(9);
    const c = new THREE.Color();
    for (let f = 0; f < 13; f++) {
      const ang = (f / 13) * Math.PI * 2 + r() * 0.3;
      const lift = 0.55 + r() * 0.75 - (f % 3) * 0.42;
      const len = 4.1 + r() * 0.9;
      const spine = (u: number) => new THREE.Vector3(px + Math.cos(ang) * len * u, py + 0.1 + lift * u * 2.2 - 3.3 * u * u, Math.sin(ang) * len * u);
      const side = new THREE.Vector3(-Math.sin(ang), 0, Math.cos(ang));
      const N = 11;
      for (let i = 0; i < N; i++) {
        const a = spine(i / N);
        const b = spine((i + 0.8) / N);
        const u = (i + 0.5) / N;
        const w = 1.25 * Math.sin(Math.min(1, u * 1.15 + 0.12) * Math.PI) ** 0.6;
        for (const s of [1, -1]) {
          const tip = spine(Math.min(1.08, u + 0.2)).addScaledVector(side, s * w);
          tip.y -= 0.35 * w + 0.12;
          for (const v of s > 0 ? [a, tip, b] : [a, b, tip]) pos.push(v.x, v.y, v.z);
          c.setHSL(0.27 + r() * 0.04, 0.42, 0.17 + u * 0.12);
          for (let q = 0; q < 3; q++) col.push(c.r, c.g, c.b);
        }
      }
    }
    const fr = new THREE.BufferGeometry();
    fr.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    fr.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
    fr.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    fr.computeVertexNormals();
    parts.push(fr);
    for (let i = 0; i < 4; i++) parts.push(tinted(new THREE.SphereGeometry(0.17, 8, 6).translate(px + Math.cos(i * 1.7) * 0.28, py - 0.25, Math.sin(i * 1.7) * 0.28), "#6d6a2c"));
    return { trunk: merge(trunk), crown: merge(parts) };
  }, []);
  const mat = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, SWAY.uniforms);
      sh.vertexShader = sh.vertexShader.replace("#include <common>", `#include <common>\n${SWAY.head}`).replace("#include <begin_vertex>", `#include <begin_vertex>\n${SWAY.body}`);
    };
    return m;
  }, []);
  const places = useMemo(() => {
    const r = rng(17);
    const out: Place[] = [];
    for (let s = COAST.from + 6; s < COAST.to; s += 15) out.push({ ...at(s + r() * 3, -17 + r() - 0.5), ry: r() * 6.28, scale: 0.86 + r() * 0.34 });
    for (let s = COAST.to + 30; s < TRACK_LENGTH; s += 26) {
      if (inRange(s, METRO)) continue;
      const side = r() < 0.5 ? 1 : -1;
      const p = at(s, side * (17 + r() * 1.5));
      if (clearance(p.x, p.z) > 16) out.push({ ...p, ry: r() * 6.28, scale: 0.75 + r() * 0.35 });
    }
    return out;
  }, []);
  const bark = useMemo(() => surface("bark", { tint: 0.5, vertex: SWAY, key: "palm" }), []);
  return (
    <>
      <Instances geometry={geo.trunk} material={bark} places={places} castShadow />
      <Instances geometry={geo.crown} material={mat} places={places} castShadow />
    </>
  );
}

/** A Padmini, split by what each part is made of. */
export function taxiGeometry() {
  const Y = "#f2b41b";
  const K = "#131217";
  const SILVER = "#e6e6ea";
  const GLASS = "#141b21";
  const wheels = [1, -1].flatMap((s) => [1.32, -1.3].map((z) => [s, z] as const));
  return {
    paint: merge([
      box(1.62, 0.5, 4.2, 0, 0.62, 0, K), box(1.32, 0.09, 1.9, 0, 1.4, -0.16, Y), box(0.5, 0.17, 0.2, 0, 1.52, 0, "#fff3c9"),
    ]),
    glass: merge([
      ...[1, -1].map((s) => box(0.05, 0.5, 2.1, s * 0.68, 1.12, -0.15, GLASS, 0, 0, s * 0.12)),
      box(1.3, 0.5, 0.05, 0, 1.12, 0.93, GLASS, 0, -0.42), box(1.3, 0.5, 0.05, 0, 1.12, -1.26, GLASS, 0, 0.36),
      ...[1, -1].flatMap((s) => [
        tinted(new THREE.CylinderGeometry(0.1, 0.1, 0.05, 12).rotateX(Math.PI / 2).translate(s * 0.62, 0.7, 2.12), "#fff2cf"),
        box(0.16, 0.12, 0.04, s * 0.68, 0.68, -2.12, "#c01818"),
      ]),
    ]),
    chrome: merge([
      ...[1, -1].map((s) => rod([-0.86, 0.46, s * 2.14], [0.86, 0.46, s * 2.14], 0.07, 0.07, SILVER, 14)),
      ...[1, -1].map((s) => box(0.02, 0.035, 4, s * 0.82, 0.74, 0, SILVER)),
      box(0.9, 0.2, 0.04, 0, 0.68, 2.12, "#b9b9be"),
      ...[1, -1].map((s) => tinted(new THREE.TorusGeometry(0.112, 0.016, 8, 20).translate(s * 0.62, 0.7, 2.14), SILVER)),
      ...[-0.5, 0.5].map((x) => rod([x, 1.55, -0.95], [x, 1.55, 0.6], 0.02, 0.02, SILVER)),
      ...[-0.9, -0.4].map((z) => rod([-0.5, 1.55, z], [0.5, 1.55, z], 0.02, 0.02, SILVER)),
      ...wheels.map(([s, z]) => tinted(new THREE.SphereGeometry(0.17, 16, 8).scale(0.3, 1, 1).translate(s * 0.83, 0.31, z), SILVER)),
    ]),
    rubber: merge(wheels.map(([s, z]) => tinted(new THREE.CylinderGeometry(0.31, 0.31, 0.2, 20).rotateZ(Math.PI / 2).translate(s * 0.74, 0.31, z), "#131315"))),
  };
}

export function Taxis() {
  const geo = useMemo(taxiGeometry, []);
  const places = useMemo(() => {
    const out: Place[] = OBSTACLES.map((o) => ({ x: o.x, z: o.z, ry: o.heading }));
    // Parked on the service road, out of play
    const r = rng(31);
    for (let s = COAST.from + 30; s < COAST.to - 30; s += 19) if (r() < 0.62) out.push(at(s + r() * 5, -30.4, Math.PI));
    return out;
  }, []);
  const mats = useMemo(() => ({
    paint: withSurface(new THREE.MeshPhysicalMaterial({ vertexColors: true, clearcoat: 1, clearcoatRoughness: 0.05 }), "steel", { bump: 0.12, rough: 0.55, metal: 0 }),
    chrome: chrome(),
    rubber: surface("rubber", { metres: 0.3, rough: 1.6 }),
    glass: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.04, metalness: 0, envMapIntensity: 1.4 }),
  }), []);
  // Hazard cones ahead of each taxi that intrudes on the road
  const cone = useMemo(() => merge([
    tinted(new THREE.ConeGeometry(0.19, 0.62, 12).translate(0, 0.34, 0), (_x, y) => new THREE.Color(y > 0.24 && y < 0.42 ? "#ffffff" : "#ff5a14")), box(0.44, 0.04, 0.44, 0, 0.02, 0, "#ff5a14"),
  ]), []);
  const cones = useMemo(() => OBSTACLES.flatMap((o) => [4, 6.5, 9].map((d, i): Place => at(o.s - d, Math.sign(o.lateral) * (9.4 + i * 1.1)))), []);
  const coneMat = useMemo(() => surface("rubber", { metres: 0.5, bump: 0.6 }, { emissive: "#ff5a14", emissiveIntensity: 0.12 }), []);
  return (
    <>
      {(["paint", "chrome", "rubber", "glass"] as const).map((k) => <Instances key={k} geometry={geo[k]} material={mats[k]} places={places} castShadow={k === "paint"} />)}
      <Instances geometry={cone} material={coneMat} places={cones} castShadow />
    </>
  );
}

/** Elevated line over the back straight: portal piers, deck, light strips and a shuttling train. */
export function Metro() {
  const a = useAtmosphere();
  const pier = useMemo(() => merge([
    ...[1, -1].flatMap((s) => [box(1.9, 9.4, 1.9, s * 16.4, 4.7, 0, "#a8a19e"), box(2.6, 0.9, 2.6, s * 16.4, 0.45, 0, "#8a8482"), box(0.3, 4.2, 2.04, s * 16.4, 4.4, 0, "#8f3f77")]),
    box(35, 1.5, 2.2, 0, 9.6, 0, "#a8a19e"),
  ]), []);
  const places = useMemo(() => {
    const out: Place[] = [];
    for (let s = METRO.from; s <= METRO.to; s += 40) out.push(at(s, 0));
    return out;
  }, []);
  const deck = useMemo(() => {
    const parts: THREE.BufferGeometry[] = [];
    for (let s = METRO.from - 30; s < METRO.to + 30; s += 10) {
      const p = trackPoint(s + 5);
      parts.push(box(9, 1.1, 10.7, p.x, 10.9, p.z, "#b7b0ac", p.heading));
      for (const l of [4.4, -4.4]) {
        const e = trackPoint(s + 5, l);
        parts.push(box(0.25, 1.1, 10.7, e.x, 11.9, e.z, "#cfc8c2", p.heading));
      }
    }
    return merge(parts);
  }, []);
  const strip = useMemo(() => {
    const parts: THREE.BufferGeometry[] = [];
    for (let s = METRO.from - 26; s < METRO.to + 24; s += 10)
      for (const l of [3.6, -3.6]) {
        const p = trackPoint(s + 5, l);
        parts.push(box(0.16, 0.08, 7.4, p.x, 10.3, p.z, l > 0 ? "#35e0ff" : "#ff4fa8", p.heading));
      }
    return merge(parts);
  }, []);
  const coach = useMemo(() => merge([
    box(2.9, 3, 17.4, 0, 13.4, 0, "#d9dde2"), box(2.94, 0.5, 17.42, 0, 12.4, 0, "#8f2f8a"), box(2.6, 0.3, 16.4, 0, 15, 0, "#9aa0a8"),
  ]), []);
  const windows = useMemo(() => merge([1, -1].map((s) => box(0.05, 1, 15.6, s * 1.47, 13.8, 0))), []);
  const train = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const span = METRO.to - METRO.from - 40;
    const u = 0.5 - 0.5 * Math.cos(clock.elapsedTime * 0.12);
    train.current?.children.forEach((c, i) => {
      const p = trackPoint(METRO.from - 10 + u * (span - 50) + i * 18);
      c.position.set(p.x, 0, p.z);
      c.rotation.y = p.heading;
    });
  });
  const concrete = useMemo(() => surface("concrete"), []);
  const shell = useMemo(() => withSurface(new THREE.MeshPhysicalMaterial({ vertexColors: true, clearcoat: 0.6, clearcoatRoughness: 0.12 }), "steel", { bump: 0.25, rough: 0.7, metal: 0.4 }), []);
  const lit = 0.5 + a.lamps * 1.9;
  return (
    <>
      <Instances geometry={pier} material={concrete} places={places} castShadow receiveShadow />
      <mesh geometry={deck} material={concrete} castShadow receiveShadow />
      <mesh geometry={strip}><meshBasicMaterial vertexColors color={new THREE.Color(lit, lit, lit)} toneMapped={false} /></mesh>
      <group ref={train}>
        {[0, 1, 2, 3].map((i) => (
          <group key={i}>
            <mesh geometry={coach} material={shell} castShadow />
            <mesh geometry={windows}><meshBasicMaterial color={new THREE.Color("#fff0c8").multiplyScalar(0.7 + a.lamps * 0.9)} toneMapped={false} /></mesh>
          </group>
        ))}
      </group>
    </>
  );
}

const SIGNS: { text: string; sub?: string; color: string; bg?: string; font?: string }[] = [
  { text: "CUTTING CHAI", sub: "24 HOURS", color: "#ffb13d" },
  { text: "वडा पाव", sub: "GARMA GARAM", color: "#ff4d5e", font: "Yatra One" },
  { text: "Café Rustom", sub: "IRANI · SINCE 1934", color: "#46f0c8", font: "Yatra One" },
  { text: "HOTEL SEA PEARL", color: "#ff57b0" },
  { text: "TALKIES", sub: "NOW SHOWING", color: "#ffd84a" },
  { text: "मुंबई", color: "#ff8b3d", font: "Yatra One" },
  { text: "BOMBIL BAR", sub: "FRESH CATCH", color: "#55c8ff" },
  { text: "JAZZ BY THE BAY", color: "#c58bff" },
  { text: "KULFI & CO", color: "#ff9ac6" },
  { text: "EVEREST BANDS", sub: "WEDDINGS · PROCESSIONS", color: "#8cff7a" },
  { text: "TYRE HOUSE", sub: "PUNCTURE · ALIGNMENT", color: "#ffffff" },
  { text: "SEA VIEW", sub: "ROOMS", color: "#5fe3ff" },
];

/** Neon signs on one atlas, so the whole city's signage is a single draw call. */
export function Neon() {
  const a = useAtmosphere();
  const tex = useMemo(() => {
    const t = canvasTexture(2048, 1536, () => {}, true);
    const paint = () => {
      const c = (t.image as HTMLCanvasElement).getContext("2d")!;
      c.clearRect(0, 0, 2048, 1536);
      c.fillStyle = "#000";
      c.fillRect(0, 0, 2048, 1536);
      SIGNS.forEach((s, i) => {
        const x = (i % 3) * 682.67;
        const y = Math.floor(i / 3) * 384;
        c.save();
        c.translate(x + 341, y + 192);
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.strokeStyle = s.color;
        c.lineWidth = 7;
        c.shadowColor = s.color;
        c.shadowBlur = 26;
        c.beginPath();
        c.roundRect(-315, -152, 630, 304, 44);
        c.stroke();
        let size = s.sub ? 118 : 140;
        const font = (px: number) => `${s.font ? 400 : 700} ${px}px ${s.font ? `"${s.font}"` : '"Saira Variable"'}, sans-serif`;
        c.font = font(size);
        size = Math.min(size, (size * 560) / c.measureText(s.text).width);
        c.font = font(size);
        c.fillStyle = s.color;
        c.fillText(s.text, 0, s.sub ? -26 : 6);
        c.shadowBlur = 8;
        c.fillStyle = "#fff";
        c.globalAlpha = 0.6;
        c.fillText(s.text, 0, s.sub ? -26 : 6);
        c.globalAlpha = 1;
        if (s.sub) {
          c.font = `600 44px "Saira Variable", sans-serif`;
          c.fillStyle = "#fff2dc";
          c.fillText(s.sub, 0, 84);
        }
        c.restore();
      });
      t.needsUpdate = true;
    };
    paint();
    // Webfonts may still be loading on first paint.
    void Promise.all([document.fonts.load('80px "Yatra One"', "मुंबई Aa"), document.fonts.load('700 80px "Saira Variable"')]).then(paint, () => {});
    return t;
  }, []);
  const geo = useMemo(() => {
    const r = rng(77);
    const parts: THREE.BufferGeometry[] = [];
    let n = 0;
    const add = (s: number, lateral: number, y: number, w: number, blade: boolean) => {
      const i = n++ % SIGNS.length;
      const p = trackPoint(s, lateral);
      if (clearance(p.x, p.z) < 14) return;
      const g = new THREE.PlaneGeometry(w, w * 0.5625);
      const uv = g.getAttribute("uv") as THREE.BufferAttribute;
      const cx = i % 3;
      const cy = 3 - Math.floor(i / 3);
      for (let k = 0; k < uv.count; k++) uv.setXY(k, (cx + uv.getX(k)) / 3, (cy + uv.getY(k)) / 4);
      // Blade signs face oncoming cars; flat ones angle towards the road.
      g.rotateY(blade ? p.heading + Math.PI + Math.sign(lateral) * 0.18 : p.heading + (lateral > 0 ? -1 : 1) * (Math.PI / 2 + 0.55));
      parts.push(tinted(g.translate(p.x, y, p.z)));
    };
    for (let s = COAST.from + 60; s < COAST.to; s += 74) add(s, -34, 8 + r() * 5, 10 + r() * 3, true);
    for (let s = COAST.to + 90; s < TRACK_LENGTH - 60; s += 38) add(s, (n % 2 ? 1 : -1) * (17.6 + r() * 1.6), 6 + r() * 4, 7 + r() * 2.4, true);
    return merge(parts);
  }, []);
  return (
    <mesh geometry={geo}>
      <meshBasicMaterial map={tex} color={new THREE.Color().setScalar(0.9 + a.lamps * 1.9)} transparent blending={a.lamps < 0.5 ? THREE.NormalBlending : THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

function boardTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const t = canvasTexture(w, h, draw);
  void Promise.all([document.fonts.load('80px "Yatra One"', "आमची Aa"), document.fonts.load('700 80px "Saira Variable"')]).then(() => {
    draw((t.image as HTMLCanvasElement).getContext("2d")!);
    t.needsUpdate = true;
  }, () => {});
  return t;
}

/** Start gantry. Its five lights follow the real countdown. */
export function Gantry() {
  const a = useAtmosphere();
  const p = trackPoint(3);
  const steel = useMemo(() => surface("steel"), []);
  const frame = useMemo(() => merge([
    ...[1, -1].flatMap((s) => [box(0.5, 9.4, 0.5, s * 14.5, 4.7, 0.9, "#26242c"), box(0.5, 9.4, 0.5, s * 14.5, 4.7, -0.9, "#26242c"), ...[2, 4, 6, 8].map((y) => box(0.2, 0.2, 1.8, s * 14.5, y, 0, "#26242c"))]),
    box(30, 0.35, 0.35, 0, 6.6, 0.8, "#26242c"), box(30, 0.35, 0.35, 0, 9.4, 0.8, "#26242c"), box(30, 0.35, 0.35, 0, 6.6, -0.8, "#26242c"), box(30, 0.35, 0.35, 0, 9.4, -0.8, "#26242c"),
    box(6.4, 1.1, 0.3, 0, 5.7, -0.8, "#0d0c11"),
  ]), []);
  const board = useMemo(() => boardTexture(2048, 192, (c) => {
    c.fillStyle = "#17100a";
    c.fillRect(0, 0, 2048, 192);
    c.fillStyle = "#ffc61a";
    for (let x = 0; x < 2048; x += 24) for (const y of [0, 168]) c.fillRect(x + (y ? 12 : 0), y, 12, 12), c.fillRect(x + (y ? 0 : 12), y + 12, 12, 12);
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = `96px "Yatra One", sans-serif`;
    c.fillText("आमची मुंबई", 330, 100, 520);
    c.fillText("Aamchi Mumbai", 1010, 100, 700);
    c.font = `700 74px "Saira Variable", sans-serif`;
    c.fillStyle = "#fff4e2";
    c.fillText("STREET APEX", 1705, 100, 560);
  }), []);
  const lights = useRef<(THREE.Mesh | null)[]>([]);
  useFrame(() => {
    // One light per 600 ms, all out (green) at zero.
    const lit = rt.clock >= 0 || !rt.live ? 0 : Math.min(5, Math.floor((rt.clock + 3000) / 600) + 1);
    const go = rt.live && rt.clock >= 0 && rt.clock < 2500;
    lights.current.forEach((m, i) => {
      const c = (m?.material as THREE.MeshBasicMaterial | undefined)?.color;
      if (go) c?.setRGB(0.3, 5, 1.2);
      else if (i < lit) c?.setRGB(7, 0.15, 0.1);
      else c?.setRGB(0.09, 0.02, 0.02);
    });
  });
  return (
    <group position={[p.x, 0, p.z]} rotation-y={p.heading}>
      <mesh geometry={frame} castShadow><primitive object={steel} attach="material" /></mesh>
      <mesh position={[0, 8, -1]} rotation-y={Math.PI}>
        <planeGeometry args={[27.6, 2.55]} />
        <meshBasicMaterial map={board} color={new THREE.Color().setScalar(0.9 + a.lamps * 0.4)} toneMapped={false} />
      </mesh>
      {[-2.4, -1.2, 0, 1.2, 2.4].map((x, i) => (
        <mesh key={x} ref={(m) => void (lights.current[i] = m)} position={[x, 5.7, -0.97]} rotation-y={Math.PI}>
          <circleGeometry args={[0.36, 20]} />
          <meshBasicMaterial toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}

/** Bus shelters, billboards on scaffolds, corner chevrons and the evening crowd on the sea wall. */
export function Street() {
  const a = useAtmosphere();
  const mats = useMemo(() => ({ steel: surface("steel", { bump: 0.6 }), chrome: chrome(), cloth: surface("canvas", { metres: 0.35, bump: 0.7 }) }), []);
  const lit = useMemo(() => new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }), []);
  useEffect(() => void lit.color.setScalar(0.7 + a.lamps * 0.8), [a, lit]);

  const shelter = useMemo(() => merge([
    box(7, 0.16, 2.2, 0, 2.75, 0, "#b3202a"), box(7, 0.4, 0.1, 0, 2.75, 1.1, "#b3202a"), box(6.8, 1.5, 0.07, 0, 1.6, -0.95, "#7f97a3"),
    box(5.4, 0.1, 0.5, 0, 0.5, -0.5, "#c9c2bb"), box(5, 0.5, 0.08, 0, 0.25, -0.6, "#8d8781"),
  ]), []);
  const rails = useMemo(() => merge([...[-3.3, 0, 3.3].map((x) => rod([x, 0, -0.9], [x, 2.75, -0.9], 0.06, 0.06, "#d8d3ce", 10)), rod([-3.3, 0.95, -0.72], [1.6, 0.95, -0.72], 0.03, 0.03, "#d8d3ce", 8)]), []);
  const shelterLit = useMemo(() => merge([box(1.5, 1.9, 0.1, 2.5, 1.55, -0.88, "#ffd690"), box(6.4, 0.05, 0.14, 0, 2.64, 0.6, "#fff0d0")]), []);
  const shelterText = useMemo(() => boardTexture(1024, 64, (c) => {
    c.fillStyle = "#b3202a";
    c.fillRect(0, 0, 1024, 64);
    c.fillStyle = "#fff";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = `46px "Yatra One", sans-serif`;
    c.fillText("बस थांबा  ·  Marine Plaza  ·  123  ·  103", 512, 36);
  }), []);
  const shelters = useMemo(() => [170, 520, 880, 1110].map((s) => at(s, -15.6, Math.PI / 2)).concat([2320, 2660, 3080].map((s) => at(s, 16, -Math.PI / 2))), []);
  const shelterSign = useMemo(() => tinted(new THREE.PlaneGeometry(6.9, 0.42).translate(0, 2.75, 1.17)), []);
  const signMat = useMemo(() => new THREE.MeshBasicMaterial({ map: shelterText }), [shelterText]);

  // Corner chevrons on the outside wall
  const chev = useMemo(() => {
    const parts: THREE.BufferGeometry[] = [];
    for (let s = 0; s < TRACK_LENGTH; s += 11) {
      const k = trackPoint(s).k;
      if (Math.abs(k) < 1 / 165) continue;
      const out = k > 0 ? -1 : 1;
      const p = trackPoint(s, out * 13.75);
      const h = new THREE.Shape();
      const w = 0.55;
      h.moveTo(-0.5, -0.6).lineTo(w - 0.5, -0.6).lineTo(w + 0.05, 0).lineTo(w - 0.5, 0.6).lineTo(-0.5, 0.6).lineTo(0.05, 0).closePath();
      const g = new THREE.ShapeGeometry(h).scale(1.25, 1.1, 1);
      // Built pointing right; mirror for left-handers. Faces oncoming traffic.
      g.rotateZ(k > 0 ? Math.PI : 0).rotateY(p.heading + Math.PI);
      const sheet = tinted(g.translate(p.x - Math.sin(p.heading) * 0.05, 2.05, p.z - Math.cos(p.heading) * 0.05), "#ffd21f");
      parts.push(sheet);
    }
    return merge(parts);
  }, []);

  const person = useMemo(() => merge([
    tinted(new THREE.CapsuleGeometry(0.2, 0.55, 3, 8).translate(0, 1.05, 0)), tinted(new THREE.SphereGeometry(0.13, 8, 6).translate(0, 1.6, 0), "#6b4632"),
    box(0.15, 0.7, 0.16, 0.1, 0.35, 0, "#2b2a33"), box(0.15, 0.7, 0.16, -0.1, 0.35, 0, "#2b2a33"),
  ]), []);
  const crowd = useMemo(() => {
    const r = rng(55);
    const cols = ["#e0483c", "#f3c53a", "#3aa0a8", "#e9e2d4", "#c65aa0", "#4a68b8", "#f08a4b", "#6bb36b"];
    const out: Place[] = [];
    for (let s = 20; s < COAST.to; s += 5) {
      if (r() < 0.45) continue;
      const seated = r() < 0.6;
      const p = at(s + r() * 3, seated ? 22.9 : 16 + r() * 5);
      out.push({ ...p, y: seated ? 0.45 : 0.16, ry: r() * 6.28, scale: 0.9 + r() * 0.2, color: cols[Math.floor(r() * cols.length)] });
    }
    return out;
  }, []);
  return (
    <>
      <Instances geometry={shelter} material={mats.steel} places={shelters} castShadow />
      <Instances geometry={rails} material={mats.chrome} places={shelters} castShadow />
      <Instances geometry={shelterLit} material={lit} places={shelters} />
      <Instances geometry={shelterSign} material={signMat} places={shelters} />
      <mesh geometry={chev}><meshBasicMaterial vertexColors color={new THREE.Color().setScalar(1 + a.lamps * 0.7)} side={THREE.DoubleSide} toneMapped={false} /></mesh>
      <Instances geometry={person} material={mats.cloth} places={crowd} castShadow layer={1} />
      <Billboards />
    </>
  );
}

function Billboards() {
  const a = useAtmosphere();
  const texes = useMemo(() => {
    const make = (bg: [string, string], big: string, small: string, ink: string, font = "Yatra One") => boardTexture(1024, 448, (c) => {
      const g = c.createLinearGradient(0, 0, 1024, 448);
      g.addColorStop(0, bg[0]);
      g.addColorStop(1, bg[1]);
      c.fillStyle = g;
      c.fillRect(0, 0, 1024, 448);
      // Rising sun rays, truck-art style
      c.globalAlpha = 0.16;
      c.fillStyle = ink;
      for (let i = 0; i < 14; i++) {
        c.beginPath();
        c.moveTo(512, 460);
        c.arc(512, 460, 760, Math.PI + (i * Math.PI) / 14, Math.PI + ((i + 0.5) * Math.PI) / 14);
        c.fill();
      }
      c.globalAlpha = 1;
      c.fillStyle = ink;
      c.textAlign = "center";
      c.textBaseline = "middle";
      let size = 190;
      const f = (px: number) => `${px}px "${font}", sans-serif`;
      c.font = f(size);
      size = Math.min(size, (size * 900) / c.measureText(big).width);
      c.font = f(size);
      c.fillText(big, 512, 200);
      c.font = `650 52px "Saira Variable", sans-serif`;
      c.fillText(small, 512, 350);
    });
    return [
      make(["#ff6a3d", "#c4206a"], "Horn OK Please", "Preferably at 300 km/h", "#fff4e2"),
      make(["#0f8f8a", "#12355e"], "समुद्र", "Sea-facing. Always.", "#ffd98a"),
      make(["#ffc61a", "#f28c1c"], "Taxi!", "Kaali-peeli drivers' union", "#17100a"),
      make(["#5b2ca0", "#e0457b"], "Monsoon Sale", "Everything must dry", "#ffe9c4"),
    ];
  }, []);
  const steel = useMemo(() => surface("steel"), []);
  const spots = [[300, -36], [700, -36], [1040, -36], [1300, 21], [1600, 22], [2290, 23], [2560, -22], [2960, 23], [3330, 22]] as const;
  const scaffold = useMemo(() => merge([
    ...[-4, 4].map((x) => rod([x, 0, 0], [x, 9, 0], 0.16, 0.16, "#57525a")), box(11.4, 5.2, 0.3, 0, 8.6, 0, "#2c2930"), box(11.4, 0.12, 0.8, 0, 5.9, 0.5, "#57525a"),
  ]), []);
  return spots.map(([s, lat], i) => {
    const p = trackPoint(s, lat);
    if (clearance(p.x, p.z) < 19) return null;
    return (
      <group key={s} position={[p.x, 0, p.z]} rotation-y={p.heading + Math.PI + Math.sign(lat) * 0.35}>
        <mesh geometry={scaffold} castShadow><primitive object={steel} attach="material" /></mesh>
        <mesh position={[0, 8.6, 0.17]}>
          <planeGeometry args={[11, 4.8]} />
          <meshBasicMaterial map={texes[i % texes.length]} color={new THREE.Color().setScalar(0.72 + a.lamps * 0.35)} toneMapped={false} />
        </mesh>
      </group>
    );
  });
}

/** Low sea mist drifting across the bay: a handful of soft sheets, not true volumetrics. */
export function Mist() {
  const a = useAtmosphere();
  const mat = useMemo(() => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { ...U, uCol: { value: new THREE.Color() } },
    vertexShader: `varying vec2 vUv; varying float vD; varying float vS; void main(){ vUv=uv; vS=instanceMatrix[3].x; vec4 c=modelViewMatrix*instanceMatrix*vec4(0.,0.,0.,1.); vec2 sc=vec2(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz)); c.xy+=position.xy*sc; vD=-c.z; gl_Position=projectionMatrix*c; }`,
    fragmentShader: `uniform vec3 uCol; uniform float uTime; varying vec2 vUv; varying float vD; varying float vS;
      float h(vec2 p){ return fract(sin(dot(p,vec2(12.98,78.23)))*43758.5); }
      float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y); }
      void main(){ vec2 q=vUv*2.-1.; float m=(1.-smoothstep(.2,1.,length(q))); float w=n(vUv*vec2(5.,2.5)+vec2(uTime*.05+vS,0.))*.7+n(vUv*vec2(13.,6.)-uTime*.04)*.3;
      float al=m*w*.3*smoothstep(12.,70.,vD)*(1.-smoothstep(500.,900.,vD)); gl_FragColor=vec4(uCol,al);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }`,
  }), []);
  useEffect(() => void mat.uniforms.uCol!.value.set(a.fog).lerp(new THREE.Color(a.horizon), 0.3), [a, mat]);
  const places = useMemo(() => {
    const r = rng(88);
    return Array.from({ length: 34 }, (_, i): Place => {
      const p = trackPoint((i / 34) * TRACK_LENGTH, i % 2 ? 34 + r() * 60 : -30 - r() * 20);
      return { x: p.x, y: 2.5 + r() * 3, z: p.z, scale: [80 + r() * 60, 9 + r() * 6, 1] };
    });
  }, []);
  const plane = useMemo(() => new THREE.PlaneGeometry(1, 1), []);
  return <Instances geometry={plane} material={mat} places={places} layer={1} />;
}
