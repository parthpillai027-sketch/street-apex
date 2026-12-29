import * as THREE from "three";
import data from "./pbr-data.json";

/**
 * Photographed surfaces from web/public/pbr. Each has three files:
 *   color.webp   base colour
 *   normal.webp  tangent-space normals, OpenGL (+Y up)
 *   arm.webp     ambient occlusion, roughness, metalness in R, G, B
 * Where each one came from is in sources.txt.
 */
export type Surface = keyof typeof data.surfaces;

/** 1 on low quality: normal maps and the second layer of asphalt are skipped */
export const lite = { value: 0 };

type Maps = { uPbrLite: THREE.IUniform; uPbrC: THREE.IUniform; uPbrN: THREE.IUniform; uPbrA: THREE.IUniform; uPbrMean: THREE.IUniform };
const cache = new Map<Surface, Maps>();

export function surfaceMaps(name: Surface): Maps {
  let m = cache.get(name);
  if (m) return m;
  const load = (file: string, srgb = false) => {
    const t = new THREE.TextureLoader().load(`/pbr/${name}/${file}.webp`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    // The road is always seen at a grazing angle; elsewhere it costs more than it shows
    t.anisotropy = name === "asphalt" ? 4 : 1;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  m = {
    uPbrLite: lite,
    uPbrC: { value: load("color", true) }, uPbrN: { value: load("normal") }, uPbrA: { value: load("arm") },
    uPbrMean: { value: new THREE.Vector3(...(data.surfaces[name].mean as [number, number, number])) },
  };
  cache.set(name, m);
  return m;
}

/**
 * Box projection: the maps are laid on along whichever axis a face points, in metres,
 * so merged geometry needs no uvs. One lookup per map; gradients are taken before the
 * axis is chosen, which keeps mip levels right along the edges.
 */
export const PBR_GLSL = /* glsl */ `
uniform sampler2D uPbrC,uPbrN,uPbrA; uniform vec3 uPbrMean; uniform float uPbrLite;
vec3 pbrC,pbrN,pbrA; vec2 pbrGx,pbrGy;
void pbrFetch(vec3 p,vec3 n,float k){
  p*=k; vec3 dx=dFdx(p),dy=dFdy(p),a=abs(n); vec2 uv;
  if(a.y>=a.x&&a.y>=a.z){ uv=p.xz; pbrGx=dx.xz; pbrGy=dy.xz; }
  else if(a.x>a.z){ uv=p.zy; pbrGx=dx.zy; pbrGy=dy.zy; }
  else { uv=p.xy; pbrGx=dx.xy; pbrGy=dy.xy; }
  pbrC=textureGrad(uPbrC,uv,pbrGx,pbrGy).rgb;
  pbrN=uPbrLite>.5?vec3(0.,0.,1.):textureGrad(uPbrN,uv,pbrGx,pbrGy).xyz*2.-1.;
  pbrA=textureGrad(uPbrA,uv,pbrGx,pbrGy).rgb;
}
/** Bends a view-space normal by the fetched normal map. eye = view-space position. */
vec3 pbrBend(vec3 eye,vec3 n,float amount){
  vec3 q0=dFdx(eye),q1=dFdy(eye); if(uPbrLite>.5) return n;
  vec3 a=cross(q1,n),b=cross(n,q0);
  vec3 T=a*pbrGx.x+b*pbrGy.x, B=a*pbrGx.y+b*pbrGy.y;
  float d=max(dot(T,T),dot(B,B)); float s=d==0.?0.:inversesqrt(d);
  return normalize(T*s*pbrN.x*amount+B*s*pbrN.y*amount+n*max(pbrN.z,.05));
}`;

interface Options {
  /** metres one repeat covers; defaults to the size of the photographed patch */
  metres?: number;
  /** 1 = the mesh's own colour, varied by the photo; 0 = the photo's colour as shot */
  tint?: number;
  /** strength of the normal map */
  bump?: number;
  /** multiplies the roughness map */
  rough?: number;
  /** replaces the metalness map; leave out to use the map */
  metal?: number;
  /** extra vertex code after begin_vertex, with its uniforms */
  vertex?: { head: string; body: string; uniforms: Record<string, THREE.IUniform> };
  /** extra fragment code: head, then after colour, after roughness/metalness, before the normal is bent */
  fragment?: { head?: string; colour?: string; rough?: string; uniforms?: Record<string, THREE.IUniform> };
  key?: string;
}

/** Turns a standard material into a photographed one. The mesh's vertex and instance colours still apply. */
export function withSurface<T extends THREE.MeshStandardMaterial>(m: T, name: Surface, o: Options = {}): T {
  const k = 1 / (o.metres ?? data.surfaces[name].metres);
  const f = (n: number) => n.toFixed(5);
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, surfaceMaps(name), o.vertex?.uniforms, o.fragment?.uniforms);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vPbrP,vPbrO;\n${o.vertex?.head ?? ""}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
      vPbrP=position; vPbrO=normal;
      #ifdef USE_INSTANCING
        vPbrP*=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
        vPbrP+=fract(instanceMatrix[3].xzx*.0137)*37.;
      #endif
      ${o.vertex?.body ?? ""}`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vPbrP,vPbrO;\n${PBR_GLSL}\n${o.fragment?.head ?? ""}`)
      .replace("#include <color_fragment>", `
      pbrFetch(vPbrP,vPbrO,${f(k)});
      #include <color_fragment>
      diffuseColor.rgb=mix(pbrC,diffuseColor.rgb*pbrC/uPbrMean,${f(o.tint ?? 1)});
      float pbrBump=${f(o.bump ?? 1)};
      ${o.fragment?.colour ?? ""}`)
      .replace("#include <metalnessmap_fragment>", `#include <metalnessmap_fragment>
      roughnessFactor=clamp(pbrA.g*${f(o.rough ?? 1)},.04,1.); metalnessFactor=${o.metal === undefined ? "pbrA.b" : f(o.metal)};
      ${o.fragment?.rough ?? ""}`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\nnormal=pbrBend(-vViewPosition,normal,pbrBump);`)
      .replace("#include <aomap_fragment>", `#include <aomap_fragment>\nreflectedLight.indirectDiffuse*=pbrA.r; reflectedLight.indirectSpecular*=pbrA.r;`);
  };
  m.customProgramCacheKey = () => `pbr|${o.key ?? ""}|${k}|${o.tint}|${o.bump}|${o.rough}|${o.metal}`;
  return m;
}

export const surface = (name: Surface, o: Options = {}, m: THREE.MeshStandardMaterialParameters = {}) =>
  withSurface(new THREE.MeshStandardMaterial({ vertexColors: true, ...m }), name, o);

/** Mirror-bright trim: bumpers, rims, rails. Shows nothing but the sky and street around it. */
export const chrome = (m: THREE.MeshStandardMaterialParameters = {}) =>
  surface("chrome", { tint: 0.25, bump: 0.3 }, m);
