import * as THREE from "three";
import type { CarSpec, Livery } from "@apex/shared";
import { REAR, SHEET, SIDE, TOP, liverySheet, tyreSheet, weaveSheet } from "./livery";

const f = (n: number) => n.toFixed(5);

/** Adds object-space position and normal, then splices code into the standard shader. */
function splice(m: THREE.MeshStandardMaterial, key: string, uniforms: Record<string, THREE.IUniform>, head: string, colour: string, rough: string, emissive = "") {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vObj;\nvarying vec3 vObjN;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvObj=position;\nvObjN=normal;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vObj;\nvarying vec3 vObjN;\n${head}`)
      .replace("#include <color_fragment>", `#include <color_fragment>\n${colour}`)
      .replace("#include <metalnessmap_fragment>", `#include <metalnessmap_fragment>\n${rough}`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>\n${emissive}`);
  };
  m.customProgramCacheKey = () => key;
  return m;
}

export function carMaterials(spec: CarSpec, look: Livery) {
  const neon = spec.id === "worli" ? 1 : 0;
  // Every lookup runs every time, so mip levels stay right where the projection changes.
  const paint = splice(
    new THREE.MeshPhysicalMaterial({
      vertexColors: true, metalness: 0.12 + 0.28 * look.gloss, roughness: 0.62 - 0.3 * look.gloss,
      clearcoat: look.gloss, clearcoatRoughness: 0.07, envMapIntensity: 1.35,
    }),
    "apex-paint",
    { uSheet: { value: liverySheet(spec, look) }, uNeon: { value: neon } },
    `uniform sampler2D uSheet; uniform float uNeon;
    vec4 at(float px,float py){ return texture2D(uSheet,vec2(px,${f(SHEET)}-py)/${f(SHEET)}); }
    float grain(vec3 p){ return fract(sin(dot(floor(p*420.),vec3(12.9898,78.233,37.719)))*43758.5453); }`,
    `vec3 on=normalize(vObjN);
    float nose=(${f(SIDE.zMax)}-vObj.z)*${f(SIDE.k)};
    float up=${f(SIDE.h)}-clamp(vObj.y,.01,1.19)*${f(SIDE.k)};
    vec4 dl=at(nose,up);
    vec4 dr=at(${f(SHEET)}-nose,up+${f(SIDE.h)});
    vec4 dt=at(nose,${f(TOP.row)}+(clamp(vObj.x,-.99,.99)+${f(TOP.half)})*${f(SIDE.k)});
    vec4 db=at((${f(REAR.half)}-clamp(vObj.x,-.64,.64))*${f(REAR.k)},${f(REAR.row + REAR.h)}-(clamp(vObj.y,${f(REAR.y0 + 0.01)},1.04)-${f(REAR.y0)})*${f(REAR.k)});
    vec4 deco=vec4(0.);
    if(vObj.z<-2.2&&on.z<-.3&&abs(on.x)<.4) deco=db;
    else if(on.x>.55) deco=dl;
    else if(on.x<-.55) deco=dr;
    else if(on.y>.3) deco=dt;
    // Endplate lettering belongs to the endplates, not the nose behind them
    if(vObj.z>1.9&&abs(on.x)>.55&&abs(vObj.x)<.9) deco=vec4(0.);
    float near=1.-smoothstep(.0012,.0035,fwidth(vObj.z)+fwidth(vObj.y));
    diffuseColor.rgb*=1.+(grain(vObj)-.5)*.22*near*(1.-uNeon);
    diffuseColor.rgb=mix(diffuseColor.rgb,deco.rgb/max(deco.a,.001),deco.a);`,
    `metalnessFactor*=1.-.8*deco.a; roughnessFactor=mix(roughnessFactor,.4,deco.a*.6);`,
    `totalEmissiveRadiance+=diffuseColor.rgb*(.2+uNeon*deco.a*.75);`,
  );

  const carbon = splice(
    new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: 0, roughness: 0.5, clearcoat: 0.55, clearcoatRoughness: 0.18, envMapIntensity: 1.1 }),
    "apex-carbon",
    { uWeave: { value: weaveSheet() } },
    `uniform sampler2D uWeave;`,
    // Brighter parts sharing this mesh are bare metal: no weave
    `float metal=smoothstep(.09,.16,vColor.g);
    vec3 an=abs(normalize(vObjN)); vec3 wp=vObj*26.;
    float wx=texture2D(uWeave,wp.zy).r, wy=texture2D(uWeave,wp.xz).r, wz=texture2D(uWeave,wp.xy).r;
    float tow=an.x>an.y&&an.x>an.z?wx:(an.y>an.z?wy:wz);
    float brushed=.88+.24*fract(sin(floor(vObj.z*900.)*12.9)*4375.5);
    diffuseColor.rgb*=mix(.35+tow*1.55,mix(1.,brushed,step(fwidth(vObj.z),.0011)),metal);`,
    `metalnessFactor=metal*.85; roughnessFactor=mix(.62-tow*.28,.34,metal);`,
  );

  const tyre = splice(
    new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0, roughness: 0.8 }),
    "apex-tyre",
    { uTyre: { value: tyreSheet() } },
    `uniform sampler2D uTyre;
    float h2(vec2 p){ return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5453); }
    float n2(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }`,
    `float rad=length(vObj.yz);
    float rubber=smoothstep(.246,.249,rad);
    float face=smoothstep(.55,.8,abs(normalize(vObjN).x))*rubber;
    vec4 side=texture2D(uTyre,vec2(-sign(vObj.x)*vObj.z,vObj.y)/.72+.5);
    float ang=atan(vObj.y,vObj.z);
    // Scrubbed tread: circumferential graining over broad patches of pick-up
    float worn=n2(vec2(vObj.x*190.,ang*3.))*.6+n2(vec2(vObj.x*22.,sin(ang)*7.+cos(ang)*5.))*.7;
    float treadK=rubber*(1.-face);
    diffuseColor.rgb*=mix(1.,.62+worn*.75,treadK);
    diffuseColor.rgb=mix(diffuseColor.rgb,side.rgb/max(side.a,.001),side.a*face*.9);
    float lathe=.86+.28*n2(vec2(rad*900.,3.));
    diffuseColor.rgb*=mix(lathe*1.5,1.,rubber);`,
    `metalnessFactor=(1.-rubber)*.82; roughnessFactor=mix(.32,mix(.88-worn*.22,.7,face),rubber);`,
  );
  return { paint, carbon, tyre, tail: new THREE.MeshBasicMaterial({ color: "#ff2020", toneMapped: false }) };
}
