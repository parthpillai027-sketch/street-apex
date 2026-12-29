"use client";
import { useMemo } from "react";
import * as THREE from "three";
import { U } from "../atmosphere";
import { NOISE, SKY } from "./glsl";

/** Arabian Sea: analytic swell normals, reflections of the sky photo by fresnel, a glitter path towards the sun. */
export function Sea() {
  const mat = useMemo(() => new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: `varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `${NOISE}${SKY}
    uniform vec3 uSeaDeep,uSeaShallow,uFog; uniform float uTime,uFogDensity,uLamps; varying vec3 vW;
    float swell(vec2 p){ float t=uTime;
      return sin(p.x*.11+t*.9+sin(p.y*.05))*.5+sin(p.y*.17-t*1.1+p.x*.06)*.32+fbm(p*.22+vec2(t*.35,-t*.22))*1.5+fbm(p*.9-vec2(t*.5,t*.3))*.42; }
    void main(){
      vec3 v=cameraPosition-vW; float dist=length(v); v/=dist;
      float e=.35+dist*.004; float amp=1.05/(1.+dist*.0065);
      float h=swell(vW.xz);
      vec3 n=normalize(vec3((h-swell(vW.xz+vec2(e,0.)))*amp/e*.42,1.,(h-swell(vW.xz+vec2(0.,e)))*amp/e*.42));
      float f=pow(1.-max(dot(n,v),0.),4.)*.9+.05;
      vec3 r=reflect(-v,n); r.y=abs(r.y);
      vec3 sky=skyColor(normalize(r),clamp(1.5+dist*.004,1.5,4.));
      vec3 deep=mix(uSeaDeep,uSeaShallow,smoothstep(.6,1.9,h)*.5);
      vec3 c=mix(deep,sky,f);
      vec3 sd=normalize(vec3(uSunDir.x,max(uSunDir.y,.06),uSunDir.z));
      float sp=pow(max(dot(normalize(r),sd),0.),180.);
      float path=pow(max(dot(normalize(-v.xz),normalize(uSunDir.xz)),0.),24.);
      c+=uSun*(sp*3.4+path*pow(max(h-.9,0.),2.)*.32);
      // Shore wash against the tetrapods
      c+=vec3(.55,.5,.5)*smoothstep(1.55,2.1,h)*exp(-dist*.02)*.22;
      float fog=1.-exp(-dist*dist*uFogDensity*uFogDensity*.55);
      c=mix(c,mix(uFog,uHorizon,.35),fog);
      gl_FragColor=vec4(c,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  }), []);
  return (
    <mesh material={mat} rotation-x={-Math.PI / 2} position={[-1700, -2.4, 0]} layers={1}>
      <planeGeometry args={[4400, 5200]} />
    </mesh>
  );
}
