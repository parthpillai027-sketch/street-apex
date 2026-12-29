"use client";
import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Environment } from "@react-three/drei";
import * as THREE from "three";
import { ATMOSPHERES, U, applyAtmosphere, sunDirection, useAtmosphere } from "../atmosphere";
import { useGame } from "../store";
import { rt } from "../runtime";
import { NOISE, SKY } from "./glsl";

const skyMaterial = (withSun: boolean) =>
  new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
    uniforms: U,
    vertexShader: `varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=p.xyww; }`,
    fragmentShader: `${NOISE}${SKY} uniform float uTime,uStars; varying vec3 vD;
    void main(){
      vec3 d=normalize(vD); vec3 c=skyColor(d);
      float s=max(dot(d,normalize(uSunDir)),0.);
      ${withSun ? "c+=uSun*smoothstep(.99955,.99975,s)*6.;" : ""}
      if(d.y>0.01){
        vec2 uv=d.xz/(d.y+.16);
        float band=fbm(uv*vec2(.9,2.6)+vec2(uTime*.004,0.));
        float cl=smoothstep(.46,.8,band)*smoothstep(.015,.16,d.y)*(1.-smoothstep(.5,.95,d.y));
        vec3 lit=mix(uMid*.62,uSun*1.05,pow(s,3.)*.8+.22);
        c=mix(c,lit,cl*.62);
        vec2 g=floor(d.xz/(d.y+.4)*190.); float st=hash21(g);
        c+=vec3(.9,.93,1.)*step(.9965,st)*uStars*(.5+.5*sin(uTime*2.+st*900.))*smoothstep(.08,.35,d.y)*(1.-cl);
      }
      gl_FragColor=vec4(c,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  });

export function Sky() {
  const a = useAtmosphere();
  const tod = useGame((s) => s.timeOfDay);
  const quality = useGame((s) => s.quality);
  const scene = useThree((s) => s.scene);
  const gl = useThree((s) => s.gl);
  const dome = useMemo(() => skyMaterial(true), []);
  const envDome = useMemo(() => skyMaterial(false), []);
  const light = useRef<THREE.DirectionalLight>(null);
  const dir = useMemo(() => sunDirection(a), [a]);

  // Must be current before Environment bakes, hence during render.
  useMemo(() => applyAtmosphere(ATMOSPHERES[tod]), [tod]);
  useEffect(() => {
    scene.fog = new THREE.FogExp2(a.fog, a.fogDensity);
    scene.environmentIntensity = a.env;
    gl.toneMappingExposure = a.exposure;
  }, [a, scene, gl]);

  useFrame((_, dt) => {
    U.uTime.value += dt;
    const l = light.current;
    if (l) {
      // Snap to a coarse grid so shadow edges do not crawl.
      const x = Math.round(rt.view.x / 4) * 4;
      const z = Math.round(rt.view.z / 4) * 4;
      const up = Math.max(dir.y, 0.2);
      l.position.set(x + dir.x * 140, up * 140, z + dir.z * 140);
      l.target.position.set(x, 0, z);
      l.target.updateMatrixWorld();
    }
  });

  return (
    <>
      <mesh material={dome} renderOrder={-10} frustumCulled={false}>
        <sphereGeometry args={[10, 40, 24]} />
      </mesh>
      <hemisphereLight args={[a.hemiSky, a.hemiGround, a.hemi]} />
      <directionalLight
        key={quality}
        ref={light}
        color={a.sun}
        intensity={a.sunPower}
        castShadow={quality !== "low"}
        shadow-mapSize={quality === "high" ? [2048, 2048] : [1024, 1024]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.05}
      >
        <orthographicCamera attach="shadow-camera" args={[-52, 52, 52, -52, 10, 320]} />
      </directionalLight>
      <Environment key={tod} frames={1} resolution={128} near={0.1} far={60}>
        <mesh material={envDome}>
          <sphereGeometry args={[30, 32, 20]} />
        </mesh>
        <mesh position={[0, -6, 0]} rotation-x={-Math.PI / 2}>
          <circleGeometry args={[30, 24]} />
          <meshBasicMaterial color={a.hemiGround} />
        </mesh>
        {/* Strip lights so paint picks up highlights that read as street lamps and neon */}
        {[-9, -3, 3, 9].map((z) => (
          <mesh key={z} position={[4, 7, z]} rotation-x={Math.PI / 2}>
            <planeGeometry args={[0.7, 3.4]} />
            <meshBasicMaterial color={new THREE.Color("#ffd49a").multiplyScalar(5 * a.lamps)} side={THREE.DoubleSide} />
          </mesh>
        ))}
        {(["#ff3d8b", "#2fd3c0"] as const).map((c, i) => (
          <mesh key={c} position={[11, 2.6, i ? 6 : -6]} rotation-y={-Math.PI / 2}>
            <planeGeometry args={[6, 1.4]} />
            <meshBasicMaterial color={new THREE.Color(c).multiplyScalar(2.6 * a.lamps)} side={THREE.DoubleSide} />
          </mesh>
        ))}
      </Environment>
    </>
  );
}
