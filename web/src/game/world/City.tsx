"use client";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { TRACK_LENGTH, WALL_AT, trackPoint } from "@apex/shared";
import { signLight, useAtmosphere } from "../atmosphere";
import { Instances } from "../Instances";
import { surface, withSurface } from "../pbr";
import { box, canvasTexture, merge, rng, rod, tinted, type Place } from "../geo";
import { COAST } from "./layout";
import { BLOCKS, KINDS, LOOPS, coastline, getStreet, type Kind } from "./street";

const BAY = 3.2;
const FLOOR = 3.4;
const TILE = 8;

/** 8x8 window tile. Two canvases from one layout: painted facade, and which rooms have lights on. */
function facadeTextures() {
  const px = 64;
  const size = px * TILE;
  const r = rng(11);
  const rooms = Array.from({ length: TILE * TILE }, () => ({ lit: r() < 0.46, warm: r(), blind: r(), ac: r() < 0.18 }));
  const each = (fn: (x: number, y: number, m: (typeof rooms)[number]) => void) => rooms.forEach((m, i) => fn((i % TILE) * px, Math.floor(i / TILE) * px, m));
  const wrap = (t: THREE.Texture) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  };
  const map = canvasTexture(size, size, (c) => {
    c.fillStyle = "#f4f0ea";
    c.fillRect(0, 0, size, size);
    for (let i = 0; i < 2600; i++) {
      c.fillStyle = `rgba(90,70,60,${r() * 0.05})`;
      c.fillRect(r() * size, r() * size, 2 + r() * 5, 6 + r() * 34);
    }
    each((x, y, m) => {
      c.fillStyle = "#b9afa6";
      c.fillRect(x + 8, y + 12, 48, 40);
      const g = c.createLinearGradient(0, y + 14, 0, y + 50);
      g.addColorStop(0, "#2c3b49");
      g.addColorStop(1, "#4c5f6c");
      c.fillStyle = g;
      c.fillRect(x + 10, y + 14, 44, 36);
      c.fillStyle = `rgba(226,214,190,${0.25 + m.blind * 0.5})`;
      c.fillRect(x + 10, y + 14, 44, 6 + m.blind * 16);
      c.fillStyle = "#e9e2d8";
      c.fillRect(x + 31, y + 14, 2, 36);
      c.fillRect(x + 10, y + 30, 44, 2);
      if (m.ac) {
        c.fillStyle = "#d3d0ca";
        c.fillRect(x + 36, y + 42, 16, 10);
      }
    });
  });
  // White where there is glass: smooth and sky-reflecting, while the wall around it stays plaster
  const glass = canvasTexture(size, size, (c) => {
    c.fillStyle = "#000";
    c.fillRect(0, 0, size, size);
    each((x, y, m) => {
      c.fillStyle = "#fff";
      for (const [gx, gw] of [[10, 21], [33, 21]] as const) c.fillRect(x + gx, y + 14, gw, 16), c.fillRect(x + gx, y + 32, gw, 18);
      c.fillStyle = "#000";
      if (m.ac) c.fillRect(x + 36, y + 42, 16, 10);
    });
  }, false);
  const glow = canvasTexture(size, size, (c) => {
    c.fillStyle = "#000";
    c.fillRect(0, 0, size, size);
    each((x, y, m) => {
      if (!m.lit) return;
      const hue = m.warm > 0.9 ? "150,220,255" : m.warm > 0.8 ? "255,140,190" : "255,196,120";
      const g = c.createLinearGradient(0, y + 14, 0, y + 50);
      g.addColorStop(0, `rgba(${hue},${0.55 + m.blind * 0.45})`);
      g.addColorStop(1, `rgba(${hue},0.35)`);
      c.fillStyle = g;
      c.fillRect(x + 10, y + 14, 21, 36);
      c.fillRect(x + 33, y + 14, 21, 36);
    });
  });
  return { map: wrap(map), glow: wrap(glow), glass: wrap(glass) };
}

/** Lit shop window: mullions, shelves, stock and someone behind the counter. */
function shopTexture() {
  return canvasTexture(256, 192, (c) => {
    const r = rng(61);
    const g = c.createLinearGradient(0, 0, 0, 192);
    g.addColorStop(0, "#ffffff");
    g.addColorStop(0.55, "#b9a48c");
    g.addColorStop(1, "#4a3a34");
    c.fillStyle = g;
    c.fillRect(0, 0, 256, 192);
    for (const y of [58, 92, 126]) {
      for (let x = 6; x < 250; x += 7 + r() * 9) {
        const h = 10 + r() * 16;
        c.fillStyle = `hsl(${r() * 360},45%,${22 + r() * 30}%)`;
        c.fillRect(x, y - h, 5 + r() * 6, h);
      }
      c.fillStyle = "#3a2b25";
      c.fillRect(0, y, 256, 4);
    }
    c.fillStyle = "#1c1416";
    c.beginPath();
    c.arc(176, 92, 13, 0, 7);
    c.fill();
    c.fillRect(158, 104, 36, 60);
    c.fillRect(0, 150, 256, 42);
    c.fillStyle = "#17110f";
    for (const x of [0, 82, 168, 250]) c.fillRect(x, 0, 6, 192);
    c.fillRect(0, 0, 256, 6);
    c.fillRect(0, 34, 256, 4);
  });
}

/** Rectangle with rounded front corners, the signature of Marine Drive's streamline blocks. */
function footprint(w: number, d: number, radius: number, grow = 0): [number, number][] {
  const hw = w / 2 + grow;
  const hd = d / 2 + grow;
  const r = Math.max(0.01, radius + grow);
  const pts: [number, number][] = [[-hw, -hd], [hw, -hd]];
  const steps = radius > 0.5 ? 7 : 1;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * (Math.PI / 2);
    pts.push([hw - r + Math.cos(a) * r, hd - r + Math.sin(a) * r]);
  }
  for (let i = 0; i <= steps; i++) {
    const a = Math.PI / 2 + (i / steps) * (Math.PI / 2);
    pts.push([-hw + r + Math.cos(a) * r, hd - r + Math.sin(a) * r]);
  }
  return pts;
}

function walls(fp: [number, number][], y0: number, y1: number, offset = 0) {
  const pos: number[] = [];
  const uv: number[] = [];
  let run = offset;
  for (let i = 0; i < fp.length; i++) {
    const a = fp[i]!;
    const b = fp[(i + 1) % fp.length]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    // Flat faces hold a whole number of bays; curves share the running width.
    const span = len > BAY ? Math.round(len / BAY) : len / BAY;
    const u0 = run / TILE;
    const u1 = (run + span) / TILE;
    run += span;
    const v0 = y0 / FLOOR / TILE;
    const v1 = y1 / FLOOR / TILE;
    pos.push(a[0], y0, a[1], b[0], y1, b[1], b[0], y0, b[1], a[0], y0, a[1], a[0], y1, a[1], b[0], y1, b[1]);
    uv.push(u0, v0, u1, v1, u1, v0, u0, v0, u0, v1, u1, v1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return tinted(g);
}

function slab(fp: [number, number][], y: number, h: number, paint: string) {
  const s = new THREE.Shape(fp.map(([x, z]) => new THREE.Vector2(x, -z)));
  return tinted(new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, y, 0), paint);
}

/** Weather on a wall: rain streaks under every ledge, soot at street level, and no two houses with the same windows. */
const HOUSE = "varying vec2 vHouse; varying vec3 vWall;";
const WEATHER = {
  vertex: { head: HOUSE, uniforms: {}, body: `
    #ifdef USE_INSTANCING
      vHouse=fract(sin(vec2(dot(instanceMatrix[3].xz,vec2(12.9898,78.233)),dot(instanceMatrix[3].xz,vec2(39.346,11.135))))*43758.5453);
      vWall=vec3(position.x+position.z,position.y,0.)*length(instanceMatrix[1].xyz);
      #if defined(USE_MAP)&&!defined(FAR_BLOCK)
        vMapUv+=floor(vHouse*8.)/8.; vEmissiveMapUv=vMapUv;
      #endif
    #endif` },
  head: `${HOUSE} float h21(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
    float soft(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+1.),f.x),f.y); }`,
  colour: `{ vec2 q=vWall.xy+vHouse*50.; float streak=smoothstep(.42,.95,soft(vec2(q.x*1.9,q.y*.16))*.75+soft(vec2(q.x*6.,q.y*.4))*.35);
      float patchy=soft(q*.33); float soot=1.-smoothstep(3.,9.,vWall.y);
      float age=.25+.75*vHouse.x;
      diffuseColor.rgb*=1.-age*clamp(streak*.42+soot*.22+smoothstep(.55,.9,patchy)*.22,0.,.62);
      diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.86,.8,.68),age*patchy*.6); }`,
};

function buildKind(k: Kind, seed: number) {
  const ground = 4.2;
  const top = ground + k.floors * FLOOR;
  const fp = footprint(k.w, k.d, k.radius);
  // Shift v so windows start on a floor line above the shops.
  const facade = [walls(fp, ground, top, seed * 3)];
  const uvs = facade[0]!.getAttribute("uv") as THREE.BufferAttribute;
  for (let i = 0; i < uvs.count; i++) uvs.setY(i, uvs.getY(i) - ground / FLOOR / TILE + seed / TILE);
  const trim: THREE.BufferGeometry[] = [];
  const light = "#fffaf0";
  trim.push(slab(footprint(k.w, k.d, k.radius, -0.5), 0, ground, "#6d5f5c"));
  trim.push(slab(footprint(k.w, k.d, k.radius, 1.1), ground - 0.35, 0.4, light));
  if (k.style === "old") {
    // Timber balconies on every floor under a tiled roof
    const z = k.d / 2;
    for (let f = 0; f < k.floors; f++) {
      const y = ground + f * FLOOR;
      trim.push(box(k.w - 0.5, 0.14, 1.15, 0, y + 0.02, z + 0.56, "#6a4a36"), box(k.w - 0.5, 0.07, 0.07, 0, y + 1.02, z + 1.08, "#5b3d2b"), box(k.w - 0.5, 0.06, 0.05, 0, y + 0.2, z + 1.08, "#5b3d2b"));
      for (let x = -k.w / 2 + 0.45; x < k.w / 2 - 0.3; x += 0.42) trim.push(box(0.045, 0.85, 0.045, x, y + 0.6, z + 1.08, "#6f4c35"));
    }
    for (let x = -k.w / 2 + 0.4; x <= k.w / 2; x += (k.w - 0.8) / Math.round(k.w / 3.2)) trim.push(box(0.16, k.floors * FLOOR, 0.16, x, ground + (k.floors * FLOOR) / 2, z + 1.06, "#5b3d2b"));
    const gable = new THREE.Shape([[-k.d / 2 - 1.5, 0], [k.d / 2 + 0.7, 0], [0, 3.1]].map(([a, b]) => new THREE.Vector2(a, b)));
    trim.push(tinted(new THREE.ExtrudeGeometry(gable, { depth: k.w + 0.3, bevelEnabled: false }).rotateY(-Math.PI / 2).rotateY(Math.PI).translate(-k.w / 2 - 0.15, top, 0), "#8c4a34"));
  } else if (k.style === "tower") {
    for (let f = 4; f < k.floors; f += 5) trim.push(slab(footprint(k.w, k.d, k.radius, 0.25), ground + f * FLOOR, 0.5, light));
    trim.push(slab(footprint(k.w, k.d, k.radius, 0.3), top, 1.1, light), box(k.w * 0.4, 3.4, k.d * 0.4, 0, top + 2.4, 0, "#bfb6ae"));
    trim.push(rod([2, top + 3, 0], [2, top + 13, 0], 0.16, 0.05, "#77706e"));
  } else {
    // Eyebrow ledges over every floor
    for (let f = 1; f <= k.floors; f++) trim.push(slab(footprint(k.w, k.d, k.radius, k.style === "chawl" ? 1.15 : 0.55), ground + f * FLOOR - 0.42, 0.2, light));
    trim.push(slab(footprint(k.w, k.d, k.radius, 0.15), top, 0.95, light));
    if (k.style === "chawl") {
      for (let x = -k.w / 2 + 0.6; x <= k.w / 2; x += 3.2) trim.push(box(0.22, k.floors * FLOOR, 0.22, x, ground + (k.floors * FLOOR) / 2, k.d / 2 + 1, "#8a5a3c"));
      for (let f = 0; f < k.floors; f++) trim.push(box(k.w + 1.4, 0.9, 0.08, 0, ground + f * FLOOR + 0.5, k.d / 2 + 1.08, "#a06a45"));
    } else {
      // Stepped central tower with fins and a flagpole
      const x = k.style === "corner" ? k.w * 0.24 : 0;
      const z = k.d / 2 + 0.3;
      trim.push(box(4.4, top - ground + 4.2, 1.3, x, (top + ground + 4.2) / 2, z, light));
      for (const [dx, h] of [[-3, 2.6], [3, 2.6], [-1.3, 5.6], [0, 6.8], [1.3, 5.6]] as const) trim.push(box(0.42, top - ground + h, 0.6, x + dx, (top + ground + h) / 2, z + 0.62, "#ffffff"));
      trim.push(rod([x, top + 6, z], [x, top + 12.5, z], 0.09, 0.04, "#776f6c"));
      trim.push(box(6, 2.4, 4, -k.w * 0.28, top + 1.9, -k.d * 0.2, "#c8bfb6"));
    }
  }
  // Shopfronts: lit glass under the canopy, striped awnings
  const r = rng(seed + 40);
  const glass: THREE.BufferGeometry[] = [];
  const awnings: THREE.BufferGeometry[] = [];
  const awn = ["#c4362f", "#1f7a6b", "#f0b51c", "#31507e", "#d96a2b"];
  for (let x = -k.w / 2 + Math.max(k.radius, 1) + 2; x < k.w / 2 - Math.max(k.radius, 1) - 1; x += 4.6) {
    if (r() < 0.8) glass.push(box(3.5, 2.5, 0.1, x, 1.75, k.d / 2 - 0.42, ["#ffd59a", "#ffe9c6", "#9be8ff", "#ffb0d0"][Math.floor(r() * 4)]!));
    awnings.push(box(3.9, 0.06, 1.7, x, 3.15, k.d / 2 + 0.5, awn[Math.floor(r() * awn.length)]!, 0, 0.32));
  }
  return { facade: merge(facade), trim: merge(trim), glass: glass.length ? merge(glass) : null, awnings: merge(awnings) };
}

export function City() {
  const a = useAtmosphere();
  const { lots, blocks } = useMemo(getStreet, []);
  const kinds = useMemo(() => KINDS.map(buildKind), []);
  const mats = useMemo(() => {
    const t = facadeTextures();
    const facade = (far: boolean) => withSurface(new THREE.MeshStandardMaterial({ map: t.map, emissiveMap: t.glow, emissive: "#ffffff" }), "plaster", {
        key: `facade${far}`,
        // Far blocks are one stretched box each: count their windows from their real size, and leave the roof bare
        vertex: far ? { ...WEATHER.vertex, body: `#define FAR_BLOCK\n${WEATHER.vertex.body}
          { vec3 sz=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz)); vec2 bays=max(vec2(1.),floor(vec2(abs(normal.z)>.5?sz.x:sz.z,sz.y)/vec2(3.2,3.4)+.5));
            vMapUv=normal.y>.5||position.y>1.?vec2(.004):(uv*bays+floor(vHouse*8.))/8.; vEmissiveMapUv=vMapUv; vWall=vec3((position.x+position.z)*sz.x,position.y*sz.y,0.); }` } : WEATHER.vertex,
        fragment: {
          uniforms: { uGlass: { value: t.glass } },
          head: `uniform sampler2D uGlass; ${WEATHER.head}`,
          colour: WEATHER.colour + "float glass=texture2D(uGlass,vMapUv).r; diffuseColor.rgb=mix(diffuseColor.rgb,sampledDiffuseColor.rgb*.45,glass); pbrBump*=1.-glass; pbrA.r=mix(pbrA.r,1.,glass);",
          rough: "roughnessFactor=mix(roughnessFactor,.08,glass); metalnessFactor=glass*.35;",
        },
      });
    return {
      facade: facade(false),
      far: facade(true),
      trim: surface("plaster", { key: "trim", vertex: WEATHER.vertex, fragment: { head: WEATHER.head, colour: WEATHER.colour } }),
      // Sun-bleached patches and grime come from the same maps read at a much larger scale
      canvas: surface("canvas", {
        key: "awning", bump: 1.4,
        fragment: { colour: `vec3 c0=pbrC,n0=pbrN,a0=pbrA; vec2 gx=pbrGx,gy=pbrGy;
          pbrFetch(vPbrP,vPbrO,.37); float wear=smoothstep(.77,.9,pbrA.g);
          pbrC=c0; pbrN=n0; pbrA=a0; pbrGx=gx; pbrGy=gy;
          float grey=dot(diffuseColor.rgb,vec3(.3,.5,.2));
          diffuseColor.rgb=mix(diffuseColor.rgb*.62,mix(diffuseColor.rgb,vec3(grey*1.3+.08),.5),wear);` },
      }, { side: THREE.DoubleSide }),
      glass: new THREE.MeshBasicMaterial({ map: shopTexture(), vertexColors: true, toneMapped: false }),
    };
  }, []);
  useEffect(() => {
    mats.facade.emissiveIntensity = mats.far.emissiveIntensity = a.windows * 1.5;
    mats.glass.color.setScalar(signLight(a, 0.5 + a.windows * 0.75));
  }, [a, mats]);

  const byKind = useMemo(() => KINDS.map((_, v) => lots.filter((l) => l.variant === v).map((l): Place => ({ x: l.x, z: l.z, ry: l.ry, color: l.color, scale: l.scale }))), [lots]);
  const block = useMemo(() => merge([tinted(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)), tinted(new THREE.BoxGeometry(0.24, 0.16, 0.3).translate(0.2, 1.08, -0.15)), tinted(new THREE.CylinderGeometry(0.06, 0.06, 0.1, 6).translate(-0.26, 1.05, 0.22), "#26272c")]), []);
  return (
    <>
      {kinds.map((k, i) => {
        const places = byKind[i]!;
        if (!places.length) return null;
        return (
          <group key={i}>
            <Instances geometry={k.facade} material={mats.facade} places={places} castShadow receiveShadow />
            <Instances geometry={k.trim} material={mats.trim} places={places} castShadow receiveShadow />
            <Instances geometry={k.awnings} material={mats.canvas} places={places.map((p) => ({ ...p, color: undefined }))} castShadow receiveShadow />
            {k.glass && <Instances geometry={k.glass} material={mats.glass} places={places.map((p) => ({ ...p, color: undefined }))} />}
          </group>
        );
      })}
      <Instances geometry={block} material={mats.far} places={blocks} castShadow receiveShadow />
      <Skyline facade={mats.facade} />
    </>
  );
}

/** Far shore: Malabar Hill curling round the bay, Nariman Point's towers, and the Sea Link on the horizon. */
function Skyline({ facade }: { facade: THREE.Material }) {
  const a = useAtmosphere();
  const towers = useMemo(() => {
    const r = rng(23);
    const out: Place[] = [];
    const add = (x: number, z: number, w: number, h: number, hill = 0) => out.push({ x, y: -4, z, ry: r() * 0.6, scale: [w, h + hill + 4, w * (0.7 + r() * 0.5)], color: ["#d8cbbf", "#c9c2cc", "#e2cdb6", "#b9c3cc"][Math.floor(r() * 4)] });
    // Malabar Hill: rises to the west across the water
    for (let i = 0; i < 74; i++) {
      const u = i / 74;
      const x = -250 - u * 940 - r() * 40;
      const z = -900 + Math.sin(u * 2.6) * 90 + u * 330 - r() * 120;
      add(x, z, 15 + r() * 15, 28 + r() * 75 * (0.5 + Math.sin(u * 3)), Math.sin(Math.min(1, u * 1.4) * Math.PI) * 22);
    }
    // Nariman Point, south
    for (let i = 0; i < 30; i++) add(-190 + r() * 420, 870 + r() * 240, 22 + r() * 18, 50 + r() * 85);
    // City depth to the east and north
    for (let i = 0; i < 90; i++) add(500 + r() * 520, -860 + r() * 1800, 18 + r() * 20, 30 + r() * 100);
    for (let i = 0; i < 34; i++) add(-160 + r() * 660, -900 - r() * 260, 18 + r() * 16, 28 + r() * 70);
    return out;
  }, []);
  const tower = useMemo(() => {
    // Unit box with uvs for a 9-bay, 20-floor face; instances stretch it, which is invisible at this range.
    const g = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const uv = g.getAttribute("uv") as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (9 / TILE), uv.getY(i) * (20 / TILE));
    return tinted(g);
  }, []);
  const link = useMemo(() => {
    const parts: THREE.BufferGeometry[] = [box(1500, 3, 14, 0, 24, 0)];
    for (const x of [-180, 180]) {
      parts.push(rod([x - 26, 0, 0], [x, 150, 0], 5, 3), rod([x + 26, 0, 0], [x, 150, 0], 5, 3));
      for (let i = 1; i <= 12; i++) for (const s of [-1, 1]) parts.push(rod([x, 60 + i * 7, 0], [x + s * i * 13, 25, 0], 0.55, 0.55, "#ffffff", 3));
    }
    for (let x = -720; x <= 720; x += 60) parts.push(box(6, 24, 8, x, 12, 0));
    return merge(parts);
  }, []);
  const lights = useMemo(() => {
    const p: number[] = [];
    for (let x = -740; x <= 740; x += 22) p.push(x, 31, 0);
    for (const x of [-180, 180]) p.push(x, 153, 0);
    return new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  }, []);
  const haze = useMemo(() => new THREE.Color(a.haze), [a]);
  return (
    <>
      <Instances geometry={tower} material={facade} places={towers} />
      <group position={[-1500, -4, -170]} rotation-y={1.15}>
        <mesh geometry={link}>
          <meshBasicMaterial color={haze} fog={false} />
        </mesh>
        <points geometry={lights}>
          <pointsMaterial color={new THREE.Color("#ffd9a0").multiplyScalar(signLight(a, 0.4 + 2 * a.lamps))} size={2.2} sizeAttenuation={false} fog={false} toneMapped={false} />
        </points>
      </group>
    </>
  );
}

/** Land, promenade, median and service road. */
export function Land() {
  const land = useMemo(() => {
    const pts = coastline().map(([x, z]) => new THREE.Vector2(x, -z));
    // Nothing under the road: potholes go deeper than this
    const loop = (lateral: number) => Array.from({ length: Math.ceil(TRACK_LENGTH / 6) }, (_, i) => {
      const p = trackPoint(i * 6, lateral);
      return new THREE.Vector2(p.x, -p.z);
    });
    const outside = new THREE.Shape(pts);
    outside.holes.push(new THREE.Path(loop(WALL_AT)));
    return new THREE.ShapeGeometry([outside, new THREE.Shape(loop(-WALL_AT))]).rotateX(-Math.PI / 2);
  }, []);
  const ribbon = useMemo(() => {
    // Flat strips, all wound to face up. A strip is a list of [left x, z, right x, z] rungs.
    const strips = (list: { y: number; rungs: number[][]; loop?: boolean; line?: [number, number] }[]) => {
      const pos: number[] = [];
      const uv: number[] = [];
      const idx: number[] = [];
      for (const { y, rungs, loop, line = [99, 99] } of list) {
        const base = pos.length / 3;
        rungs.forEach(([ax, az, bx, bz], i) => {
          pos.push(ax!, y, az!, bx!, y, bz!);
          // Metres either side of the painted line, and metres along
          uv.push(line[0], i * 4, line[1], i * 4);
          if (i === rungs.length - 1 && !loop) return;
          const [a, b] = [base + i * 2, base + ((i + 1) % rungs.length) * 2];
          idx.push(a, a + 1, b, a + 1, b + 1, b);
        });
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    };
    const run = (s0: number, s1: number, l0: number, l1: number, y: number, line = 99) => ({
      y, line: [l0 - line, l1 - line] as [number, number], rungs: Array.from({ length: Math.max(2, Math.ceil((s1 - s0) / 4) + 1) }, (_, i, all = Math.max(1, Math.ceil((s1 - s0) / 4))) => {
        const [a, b] = [trackPoint(s0 + ((s1 - s0) * i) / all, l0), trackPoint(s0 + ((s1 - s0) * i) / all, l1)];
        return [a.x, a.z, b.x, b.z];
      }),
    });
    const lane = 2.1;
    const lanes = LOOPS.map((l) => {
      const n = l.x.length;
      return { y: 0, loop: true, rungs: Array.from({ length: Math.floor(n / 2) }, (_, i) => {
        const [k, a, b] = [i * 2, (i * 2 + n - 2) % n, (i * 2 + 2) % n];
        const d = Math.hypot(l.x[b]! - l.x[a]!, l.z[b]! - l.z[a]!);
        const [tx, tz] = [(l.x[b]! - l.x[a]!) / d, (l.z[b]! - l.z[a]!) / d];
        return [l.x[k]! + tz * lane, l.z[k]! - tx * lane, l.x[k]! - tz * lane, l.z[k]! + tx * lane];
      }) };
    });
    // Footpaths stop where a cross street comes through
    const walks = [[-1, COAST.from, COAST.to + 60, 32.1, 38], [1, 1465, TRACK_LENGTH - 120, 27.2, 31.6], [-1, 1290, TRACK_LENGTH - 50, 27.2, 31.6]].flatMap(([side, from, to, l0, l1]) => {
      const ends = BLOCKS.filter((b) => b.side === side && b.from > from! - 60 && b.to < to! + 60).flatMap((b) => [b.from - 2.6, b.from + 6.6, b.to - 6.6, b.to + 2.6]);
      const stops = [from!, ...ends, to!];
      const out = [];
      for (let i = 0; i < stops.length; i += 2) if (stops[i + 1]! - stops[i]! > 1) out.push(run(stops[i]!, stops[i + 1]!, side! > 0 ? l1! : -l0!, side! > 0 ? l0! : -l1!, 0.16));
      return out;
    });
    return {
      promenade: strips([run(-60, COAST.to + 90, 22.4, 13.6, 0.16), ...walks]),
      median: strips([run(-60, COAST.to + 90, -13.6, -20.5, 0.2)]),
      service: strips([run(-60, COAST.to + 90, -20.5, -32.1, 0, -24.7), run(1455, TRACK_LENGTH - 100, 27.2, 13.4, 0, 21.6), run(1280, TRACK_LENGTH - 40, -13.4, -27.2, 0, -21.6)]),
      lanes: strips(lanes),
    };
  }, []);
  const seawall = useMemo(() => {
    const parts: THREE.BufferGeometry[] = [];
    for (let s = -70; s < COAST.to + 110; s += 4) {
      const p = trackPoint(s + 2, 23);
      parts.push(box(1.1, 3.6, 4.5, p.x, -0.95, p.z, "#c9bba9", p.heading));
    }
    return merge(parts);
  }, []);
  const tetra = useMemo(() => merge([0, 1, 2, 3].map((i) => {
    const d = new THREE.Vector3([1, -1, -1, 1][i]!, [1, 1, -1, -1][i]!, [1, -1, 1, -1][i]!).normalize().multiplyScalar(1.15);
    return rod([0, 0, 0], [d.x, d.y, d.z], 0.42, 0.28, "#8f8780", 5);
  })), []);
  const tetras = useMemo(() => {
    const r = rng(3);
    const out: Place[] = [];
    for (let s = -60; s < COAST.to + 90; s += 3.1) for (let j = 0; j < 2; j++) {
      const p = trackPoint(s + r(), 25.2 + j * 2.4 + r());
      out.push({ x: p.x, y: -0.9 - j * 1.1 + r() * 0.4, z: p.z, ry: r() * 6, scale: 1.15 + r() * 0.6 });
    }
    return out;
  }, []);
  const mats = useMemo(() => {
    const flat = { vertexColors: false, side: THREE.DoubleSide };
    return {
      concrete: surface("concrete"),
      land: surface("concrete", { metres: 9 }, { ...flat, color: "#4a4548" }),
      paving: surface("paving", { tint: 0.35 }, { ...flat, color: "#a8998b" }),
      grass: surface("grass", { tint: 0.3 }, { ...flat, color: "#34502f" }),
      // Worn dashes between the lanes, oil down the middle of each, and dust gathering at the kerbs
      service: surface("asphalt", {
        key: "street", vertex: { head: "varying vec2 vLane;", body: "vLane=uv;", uniforms: {} },
        fragment: { head: "varying vec2 vLane;", colour: `float across=abs(vLane.x), aged=dot(pbrC/uPbrMean,vec3(.33));
          diffuseColor.rgb*=1.-.28*smoothstep(1.1,.2,abs(across-1.6));
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.27,.21,.15)*aged,smoothstep(2.2,6.,across)*.5*step(across,50.));
          float dash=step(across,.07)*step(fract(vLane.y/9.),.36)+step(abs(across-3.15),.05); float px=fwidth(vLane.x);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.62,.6,.55),clamp(dash,0.,1.)*smoothstep(.62,1.1,aged)*.7*(1.-smoothstep(.1,.5,px)));` },
      }, { ...flat, color: "#5b5654" }),
      lanes: surface("asphalt", {}, { ...flat, color: "#544f4d", polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 }),
    };
  }, []);
  return (
    <>
      <mesh geometry={land} material={mats.land} renderOrder={1} position-y={-0.06} receiveShadow layers={1} />
      <mesh geometry={ribbon.promenade} material={mats.paving} receiveShadow layers={1} />
      <mesh geometry={ribbon.median} material={mats.grass} receiveShadow layers={1} />
      <mesh geometry={ribbon.service} material={mats.service} receiveShadow layers={1} />
      {/* Same height as the streets it joins, so it is simply painted after them */}
      <mesh geometry={ribbon.lanes} material={mats.lanes} renderOrder={1} receiveShadow layers={1} />
      <mesh geometry={seawall} material={mats.concrete} />
      <Instances geometry={tetra} material={mats.concrete} places={tetras} layer={1} />
    </>
  );
}
