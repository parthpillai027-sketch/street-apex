"use client";
import { useEffect, useMemo } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { TRACK_LENGTH, WALL_AT } from "@apex/shared";
import { U, signLight, useAtmosphere } from "../atmosphere";
import { useGame } from "../store";
import { damageTexture, roadChunks } from "./roadMesh";
import { PBR_GLSL, lite, surface, surfaceMaps } from "../pbr";
import { NOISE } from "./glsl";
import { sweep } from "../geo";
import { Stones } from "./Stones";

const R = {
  uReflect: { value: null as THREE.Texture | null },
  uReflectOn: { value: 0 },
  uReflectMatrix: { value: new THREE.Matrix4() },
  uLen: { value: TRACK_LENGTH },
};

const gravelUniforms = () => {
  const g = surfaceMaps("gravel");
  return { uGravC: g.uPbrC, uGravN: g.uPbrN, uGravA: g.uPbrA, uDamage: { value: damageTexture() }, uLight: U.uLight };
};

/** Map texel: height (of full depth), slope along u and v, openness to the sky. vMap turns road axes into map axes. */
const HOLE_HEAD = /* glsl */ `
precision highp sampler2DArray;
uniform sampler2DArray uDamage; uniform sampler2D uGravC,uGravN,uGravA; uniform vec3 uLight;
varying vec4 vHole,vMap; varying vec2 vDir;
vec3 holeN; float exposed,holeAo,holeSun;
float holeAt(vec2 q){ return textureLod(uDamage,vec3(q*.5+.5,floor(vHole.z+.5)),0.).r*vHole.w*step(max(abs(q.x),abs(q.y)),1.); }
`;
const HOLE_COLOUR = /* glsl */ `
{
  float layer=floor(vHole.z+.5); vec2 q=vHole.xy;
  float on=step(max(abs(q.x),abs(q.y)),1.);
  vec4 H=texture(uDamage,vec3(q*.5+.5,layer))*on; H.a=mix(1.,H.a,on);
  float h=H.r*vHole.w;
  vec2 g=H.gb*vHole.w; float gs=g.x*vMap.x+g.y*vMap.z, gl2=g.x*vMap.y+g.y*vMap.w;
  vec3 T=vec3(vDir.x,0.,vDir.y), L=vec3(vDir.y,0.,-vDir.x);
  holeN=normalize(vec3(0.,1.,0.)-T*gs-L*gl2);
  holeAo=H.a;
  // March towards the sun through the height map: the near wall shades the floor, the far wall catches the light
  vec3 sun=uLight;
  vec2 flat2=vec2(dot(sun,T),dot(sun,L)); float run=length(flat2); flat2/=max(run,1e-4);
  float rise=sun.y/max(run,1e-4);
  vec2 dq=vec2(flat2.x*vMap.x+flat2.y*vMap.y,flat2.x*vMap.z+flat2.y*vMap.w);
  float far=clamp((.012-h)/rise,0.,1.1); holeSun=1.;
  if(uPbrLite<.5&&far>.02) for(int i=1;i<=14;i++){
    float t=far*pow(float(i)/14.,1.4);
    holeSun=min(holeSun,1.-smoothstep(.0,.012+t*.035,holeAt(q+dq*t)-h-t*rise));
  }
  float hole=step(layer,5.5);
  // Base course shows below the tar; the tar itself is a dark band at the top of the wall
  exposed=hole*smoothstep(.02,.034,-h);
  // Seen from above on the floor and from the side on the walls, so nothing smears down them
  vec2 guv=vWp.xz*1.1; vec3 side=vec3(vWp.x,vWp.y+h,vWp.z)*1.1;
  vec3 w3=abs(holeN); w3=w3*w3*w3; w3/=w3.x+w3.y+w3.z;
  vec3 gc=texture2D(uGravC,guv).rgb*w3.y+texture2D(uGravC,side.zy).rgb*w3.x+texture2D(uGravC,side.xy).rgb*w3.z;
  float gl=dot(gc,vec3(.3,.5,.2)); gc=mix(vec3(gl),gc,.25)*vec3(1.12,1.,.86); gc*=.55+gl*3.2;
  vec3 cut=vec3(.022,.021,.022)*(.7+.6*dot(stone,vec3(.333)));
  c=mix(c,cut,smoothstep(.004,.012,-h)*mix(.8,1.,hole));
  c=mix(c,gc,exposed);
  // Fresh tar in the patches
  float tar=step(9.5,layer)*smoothstep(.002,.007,h);
  c=mix(c,vec3(.026,.026,.029)*(.6+.4*stone),tar*.9);
  float gone=max(smoothstep(.003,.009,-h),tar);
  paintMask*=1.-gone; wet*=1.-gone;
  pbrN=mix(pbrN,(texture2D(uGravN,guv).xyz*2.-1.)*vec3(1.8*w3.y,1.8*w3.y,1.),exposed); pbrA=mix(pbrA,texture2D(uGravA,guv).rgb,exposed);
  pbrA.g=mix(pbrA.g,.62,tar);
}`;
/** Headlights still reach in at night, so the sun's shadow counts for less as the lamps come up. */
const HOLE_LIGHT = /* glsl */ `
  { float k=mix(1.,holeSun,1.-.5*min(uLamps,1.)); reflectedLight.directDiffuse*=k; reflectedLight.directSpecular*=k;
    reflectedLight.indirectDiffuse*=holeAo; reflectedLight.indirectSpecular*=holeAo; }`;

/**
 * Wet asphalt with painted markings, all analytic so it stays sharp at any distance.
 * The broken version is for cells with damage in them: the mesh is already pushed into shape there,
 * and the same height map gives per-pixel slopes, the shadow a hole casts into itself, and what is exposed.
 */
function roadMaterial(broken: boolean) {
  const m = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.6, metalness: 0, envMapIntensity: 0.14 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, R, surfaceMaps("asphalt"), broken ? gravelUniforms() : {}, { uTime: U.uTime, uLamps: U.uLamps });
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>\nattribute vec3 aRoad; varying vec3 vRoad;\n${broken ? "attribute vec4 aHole,aMap; attribute vec2 aDir; varying vec4 vHole,vMap; varying vec2 vDir;" : ""}\n varying vec3 vWp; uniform mat4 uReflectMatrix; varying vec4 vRefl;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\nvRoad=aRoad; vWp=(modelMatrix*vec4(position,1.)).xyz; vRefl=uReflectMatrix*vec4(vWp,1.);${broken ? "vHole=aHole; vMap=aMap; vDir=aDir;" : ""}`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
      ${NOISE}${PBR_GLSL}
      varying vec3 vRoad; varying vec3 vWp; varying vec4 vRefl;
      uniform sampler2D uReflect; uniform float uReflectOn,uTime,uLen,uLamps;
      float wet; float paintMask;
      ${broken ? HOLE_HEAD : ""}
      float line(float x,float c,float w){ float a=fwidth(x)*.75; return 1.-smoothstep(w*.5-a,w*.5+a,abs(x-c)); }
      float band(float x,float a0,float a1){ float a=fwidth(x)*.75; return smoothstep(a0-a,a0+a,x)*(1.-smoothstep(a1-a,a1+a,x)); }
      `)
      .replace("#include <color_fragment>", `#include <color_fragment>
      {
        float lat=vRoad.x, s=vRoad.y; float al=abs(lat);
        float near=1.-smoothstep(20.,90.,distance(cameraPosition,vWp));
        // Two offset layers of the photo, traded by slow noise, so the repeat never shows
        vec3 c2=vec3(0.),n2=vec3(0.),a2=vec3(0.); float lay=0.;
        if(uPbrLite<.5){
          pbrFetch(vWp.zyx*vec3(1.,1.,-1.)+vec3(41.3,0.,17.9),vec3(0.,1.,0.),.147);
          c2=pbrC; n2=pbrN; a2=pbrA;
          lay=smoothstep(.35,.65,fbm(vWp.xz*.13+3.));
        }
        pbrFetch(vWp,vec3(0.,1.,0.),.31);
        pbrC=mix(pbrC,c2,lay); pbrA=mix(pbrA,a2,lay); pbrN=mix(pbrN,vec3(n2.y,-n2.x,n2.z),lay);
        vec3 stone=pbrC/uPbrMean;
        float grain=clamp(dot(stone,vec3(.333))*.5,0.,1.);
        float patchy=fbm(vWp.xz*.09);
        vec3 c=mix(vec3(.052,.052,.056),vec3(.112,.108,.109),patchy)*stone;
        // Rubbered-in racing groove and the odd repaired trench
        c*=1.-.34*exp(-pow(abs(al-3.6)/1.5,2.));
        float seam=line(mod(s,57.),28.,.07)*step(.45,hash21(vec2(floor(s/57.),3.)));
        c*=1.-.5*seam;
        // Puddles sit in the lows and towards the gutters
        float low=fbm(vWp.xz*.055+7.)+.13*smoothstep(4.,11.,al);
        wet=smoothstep(.58,.70,low);
        c*=1.-.45*wet;
        paintMask=0.;
        vec3 white=vec3(.78,.76,.70);
        float worn=mix(1.,.62+.5*vnoise(vWp.xz*4.),near);
        float edge=line(al,10.55,.16);
        float dash=line(al,3.65,.13)*band(mod(s,12.),0.,4.5);
        paintMask=max(edge,dash)*worn;
        c=mix(c,white,paintMask*.85);
        // Kerbs in corners, concrete gutter elsewhere
        float shoulder=smoothstep(10.98,11.02,al);
        vec3 gutter=mix(vec3(.13,.125,.125),vec3(.19,.18,.175),grain);
        float stripe=step(.5,fract(s/5.))
        ; vec3 kerbC=mix(vec3(.72,.70,.66),vec3(.62,.035,.03),stripe);
        float onKerb=vRoad.z*(1.-smoothstep(12.18,12.22,al));
        c=mix(c,mix(gutter,kerbC,step(.5,onKerb)),shoulder);
        // Start line and grid boxes
        float ls=s>uLen*.5?s-uLen:s;
        float sl=band(ls,-1.3,1.3)*(1.-shoulder);
        float chk=mod(floor(lat/.65)+floor((ls+1.3)/.65),2.);
        c=mix(c,mix(vec3(.02),white,chk),sl);
        for(int i=0;i<4;i++){
          float gs=-(12.+float(i)*9.)+2.95; float gl=mod(float(i),2.)<.5?3.6:-3.6;
          float dl=lat-gl;
          float front=line(ls,gs,.18)*band(dl,-1.35,1.35);
          float sides=(line(dl,-1.35,.14)+line(dl,1.35,.14))*band(ls,gs-1.8,gs);
          c=mix(c,white,min(1.,front+sides)*.9);
        }
        // Grime and lost light where the barrier meets the tar
        c*=1.-.55*exp(-max(13.2-al,0.)/.32);
        ${broken ? HOLE_COLOUR : ""}
        diffuseColor.rgb=c;
      }`)
      .replace("#include <roughnessmap_fragment>", `float roughnessFactor=mix(pbrA.g*mix(.95,.72,vnoise(vWp.xz*1.7)),.07,wet);
        roughnessFactor=mix(roughnessFactor,.55,paintMask*.6*(1.-wet));`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
      ${broken ? "normal=normalize((viewMatrix*vec4(holeN,0.)).xyz);" : ""}
      normal=pbrBend(-vViewPosition,normal,(1.-wet)*(1.-paintMask*.5));`)
      .replace("#include <aomap_fragment>", "#include <aomap_fragment>\nreflectedLight.indirectDiffuse*=pbrA.r;" + (broken ? HOLE_LIGHT : ""))
      .replace("#include <opaque_fragment>", `
      if(uReflectOn>.5){
        vec2 uv=vRefl.xy/vRefl.w;
        float d=distance(cameraPosition,vWp);
        float rip=(vnoise(vWp.xz*2.4+uTime*.25)-.5)*.004*wet+(vnoise(vWp.xz*21.)-.5)*.02*(1.-wet)/(1.+d*.08);
        uv.x+=rip/(1.+d*.02);
        // Damp asphalt smears lights into vertical streaks; puddles stay sharp.
        float spread=mix(.085,.008,wet)/(1.+d*.012);
        vec3 acc=vec3(0.); float w=0.;
        for(int i=0;i<9;i++){ float t=(float(i)-3.)/5.; float k=exp(-t*t*2.2); acc+=texture2D(uReflect,uv+vec2(rip*t,t*spread)).rgb*k; w+=k; }
        acc/=w;
        vec3 vd=normalize(cameraPosition-vWp);
        float fr=pow(1.-clamp(vd.y,0.,1.),3.5);
        float amt=mix(.36,.85,wet)*(.07+.93*fr)*(1.-paintMask*.5)${broken ? "*(1.-exposed)*holeAo" : ""};
        outgoingLight=outgoingLight*(1.-amt*.55)+acc*amt;
      }
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => `road|${broken}`;
  return m;
}

/** Renders the world mirrored in the road plane into a small target. */
function useReflection(enabled: boolean) {
  const { gl, scene, size } = useThree();
  const target = useMemo(() => new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, samples: 0 }), []);
  const cam = useMemo(() => new THREE.PerspectiveCamera(), []);
  useEffect(() => () => target.dispose(), [target]);
  useEffect(() => {
    const k = 0.5;
    target.setSize(Math.max(64, Math.round(size.width * k)), Math.max(64, Math.round(size.height * k)));
  }, [size, target]);
  useEffect(() => {
    R.uReflect.value = target.texture;
    R.uReflectOn.value = enabled ? 1 : 0;
  }, [enabled, target]);

  const tmp = useMemo(() => ({ p: new THREE.Vector3(), d: new THREE.Vector3(), u: new THREE.Vector3(), t: new THREE.Vector3() }), []);
  useFrame(({ camera }) => {
    if (!enabled) return;
    camera.updateMatrixWorld();
    const { p, d, u, t } = tmp;
    p.setFromMatrixPosition(camera.matrixWorld);
    camera.getWorldDirection(d);
    u.set(0, 1, 0).transformDirection(camera.matrixWorld);
    cam.position.set(p.x, -p.y, p.z);
    cam.up.set(u.x, -u.y, u.z);
    cam.lookAt(t.set(p.x + d.x, -p.y - d.y, p.z + d.z));
    cam.projectionMatrix.copy(camera.projectionMatrix);
    cam.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    cam.updateMatrixWorld();
    R.uReflectMatrix.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);

    const shadows = gl.shadowMap.autoUpdate;
    const tone = gl.toneMapping;
    const prev = gl.getRenderTarget();
    gl.shadowMap.autoUpdate = false;
    gl.toneMapping = THREE.NoToneMapping;
    const detail = lite.value;
    lite.value = 1;
    gl.setRenderTarget(target);
    gl.clear();
    gl.render(scene, cam);
    gl.setRenderTarget(prev);
    gl.toneMapping = tone;
    lite.value = detail;
    gl.shadowMap.autoUpdate = shadows;
  });
}

export function Road() {
  const quality = useGame((s) => s.quality);
  const chunks = useMemo(roadChunks, []);
  const mats = useMemo(() => ({ sound: roadMaterial(false), broken: roadMaterial(true) }), []);
  useReflection(quality === "high");

  const walls = useMemo(() => {
    const white = new THREE.Color("#cfc6bd");
    const yellow = new THREE.Color("#f0b51c");
    const black = new THREE.Color("#17151a");
    // Kaali-peeli banding on the traffic face, plain concrete on top and behind.
    const paint = (s: number, i: number) => (i === 1 ? (Math.floor(s / 6) % 2 ? yellow : black) : white);
    const profile = (side: number): [number, number][] =>
      ([[0, 0], [0.12, 0.3], [0.22, 0.66], [0.26, 0.98], [0.5, 0.98], [0.62, 0]] as const).map(([l, y]) => [side * (WALL_AT + l), y]);
    return [sweep(profile(1), 0, TRACK_LENGTH, 3, paint, false), sweep(profile(-1), 0, TRACK_LENGTH, 3, paint, true)];
  }, []);
  const strips = useMemo(() => {
    const strip = (side: number): [number, number][] => [[side * (WALL_AT + 0.24), 0.9], [side * (WALL_AT + 0.25), 0.965]];
    return [sweep(strip(1), 0, TRACK_LENGTH, 4, undefined, false), sweep(strip(-1), 0, TRACK_LENGTH, 4, undefined, true)];
  }, []);
  const wall = useMemo(() => surface("concrete", { bump: 0.8 }, { side: THREE.DoubleSide }), []);
  const a = useAtmosphere();
  // The strips on the barriers stay easy to see at dusk and midnight
  const strip = signLight(a, a.lamps < 0.5 ? 0.92 : 2.65);

  return (
    <>
      {/* Layer 1: the mirror camera only sees layer 0, so the road never reflects itself. */}
      {chunks.map((c, i) => (
        <group key={i}>
          <mesh geometry={c.sound} material={mats.sound} receiveShadow layers={1} />
          {c.broken && <mesh geometry={c.broken} material={mats.broken} receiveShadow layers={1} />}
        </group>
      ))}
      <Stones />
      {walls.map((g, i) => (
        <mesh key={i} geometry={g} material={wall} receiveShadow castShadow />
      ))}
      {strips.map((g, i) => (
        <mesh key={i} geometry={g}>
          <meshBasicMaterial color={new THREE.Color(i ? "#ff3d8b" : "#28d7c4").multiplyScalar(strip)} side={THREE.DoubleSide} toneMapped={false} />
        </mesh>
      ))}
    </>
  );
}
