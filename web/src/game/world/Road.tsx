"use client";
import { useEffect, useMemo } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { TRACK, TRACK_LENGTH, WALL_AT, trackPoint } from "@apex/shared";
import { U } from "../atmosphere";
import { useGame } from "../store";
import { PBR_GLSL, lite, surface, surfaceMaps } from "../pbr";
import { NOISE } from "./glsl";
import { sweep } from "../geo";

function roadGeometry() {
  const n = TRACK.samples.length;
  const lats = [-WALL_AT - 0.3, -6, 0, 6, WALL_AT + 0.3];
  const pos: number[] = [];
  const road: number[] = [];
  const idx: number[] = [];
  // How kerby the edge is here: looks a little ahead and behind so kerbs lead into corners.
  const kerb = (s: number) => {
    let k = 0;
    for (let d = -36; d <= 36; d += 6) k = Math.max(k, Math.abs(trackPoint(s + d).k));
    return k > 1 / 330 ? 1 : 0;
  };
  for (let i = 0; i <= n; i++) {
    const s = i * TRACK.step;
    const p = trackPoint(s);
    const k = kerb(s);
    for (const l of lats) {
      pos.push(p.x + p.tz * l, 0, p.z - p.tx * l);
      road.push(l, s, k);
    }
  }
  for (let i = 0; i < n; i++)
    for (let j = 0; j < lats.length - 1; j++) {
      const a = i * lats.length + j;
      const b = a + lats.length;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("aRoad", new THREE.Float32BufferAttribute(road, 3));
  g.setIndex(idx);
  g.setAttribute("normal", new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  return g;
}

const R = {
  uReflect: { value: null as THREE.Texture | null },
  uReflectOn: { value: 0 },
  uReflectMatrix: { value: new THREE.Matrix4() },
  uLen: { value: TRACK_LENGTH },
};

/** Wet asphalt with painted markings, all analytic so it stays sharp at any distance. */
function roadMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.6, metalness: 0, envMapIntensity: 0.14 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, R, surfaceMaps("asphalt"), { uTime: U.uTime, uLamps: U.uLamps });
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 aRoad; varying vec3 vRoad; varying vec3 vWp; uniform mat4 uReflectMatrix; varying vec4 vRefl;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvRoad=aRoad; vWp=(modelMatrix*vec4(position,1.)).xyz; vRefl=uReflectMatrix*vec4(vWp,1.);");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
      ${NOISE}${PBR_GLSL}
      varying vec3 vRoad; varying vec3 vWp; varying vec4 vRefl;
      uniform sampler2D uReflect; uniform float uReflectOn,uTime,uLen,uLamps;
      float wet; float paintMask;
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
        diffuseColor.rgb=c;
      }`)
      .replace("#include <roughnessmap_fragment>", `float roughnessFactor=mix(pbrA.g*mix(.95,.72,vnoise(vWp.xz*1.7)),.07,wet);
        roughnessFactor=mix(roughnessFactor,.55,paintMask*.6*(1.-wet));`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
      normal=pbrBend(-vViewPosition,normal,(1.-wet)*(1.-paintMask*.5));`)
      .replace("#include <aomap_fragment>", "#include <aomap_fragment>\nreflectedLight.indirectDiffuse*=pbrA.r;")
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
        float amt=mix(.36,.85,wet)*(.07+.93*fr)*(1.-paintMask*.5);
        outgoingLight=outgoingLight*(1.-amt*.55)+acc*amt;
      }
      #include <opaque_fragment>`);
  };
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
  const geo = useMemo(roadGeometry, []);
  const mat = useMemo(roadMaterial, []);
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
  const lamps = useLampPower();

  return (
    <>
      {/* Layer 1: the mirror camera only sees layer 0, so the road never reflects itself. */}
      <mesh geometry={geo} material={mat} receiveShadow layers={1} />
      {walls.map((g, i) => (
        <mesh key={i} geometry={g} material={wall} receiveShadow castShadow />
      ))}
      {strips.map((g, i) => (
        <mesh key={i} geometry={g}>
          <meshBasicMaterial color={new THREE.Color(i ? "#ff3d8b" : "#28d7c4").multiplyScalar(0.35 + 2.3 * lamps)} side={THREE.DoubleSide} toneMapped={false} />
        </mesh>
      ))}
    </>
  );
}

function useLampPower() {
  const tod = useGame((s) => s.timeOfDay);
  return tod === "golden" ? 0.25 : 1;
}
