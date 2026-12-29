"use client";
import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Environment } from "@react-three/drei";
import * as THREE from "three";
import { ATMOSPHERES, U, applyAtmosphere, useAtmosphere } from "../atmosphere";
import { useGame } from "../store";
import { lite } from "../pbr";
import { useSky } from "../sky";
import { SKY } from "./glsl";
import { CASCADES, aim, patchShadows, shadowCamera } from "./sunlight";

patchShadows();

/** The dome shows the photo as shot; the copy baked for reflections caps the sun, which the directional light already covers. */
const skyMaterial = (cap: number) =>
  new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
    uniforms: U,
    vertexShader: `varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=p.xyww; }`,
    fragmentShader: `${SKY} varying vec3 vD;
    void main(){
      gl_FragColor=vec4(min(skyColor(vD,0.),vec3(${cap.toFixed(1)})),1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  });

export function Sky() {
  const a = useAtmosphere();
  const tod = useGame((s) => s.timeOfDay);
  const quality = useGame((s) => s.quality);
  const shown = useSky(tod);
  const scene = useThree((s) => s.scene);
  const gl = useThree((s) => s.gl);
  const dome = useMemo(() => skyMaterial(60), []);
  const envDome = useMemo(() => skyMaterial(12), []);
  const lights = useRef<(THREE.DirectionalLight | null)[]>([]);
  const frame = useRef(0);

  // Must be current before Environment bakes, hence during render.
  useMemo(() => applyAtmosphere(ATMOSPHERES[tod]), [tod]);
  useEffect(() => {
    scene.fog = new THREE.FogExp2(a.fog, a.fogDensity);
    scene.environmentIntensity = a.env;
    gl.toneMappingExposure = a.exposure;
  }, [a, scene, gl]);

  useFrame(({ camera }, dt) => {
    lite.value = quality === "low" ? 1 : 0;
    U.uTime.value += dt;
    aim(lights.current, camera);
    // The wide map covers slow, distant things: every other frame is plenty
    const wide = lights.current[1];
    if (wide) {
      wide.shadow.autoUpdate = false;
      if (frame.current++ % 2 === 0) wide.shadow.needsUpdate = true;
    }
  });

  return (
    <>
      <mesh material={dome} renderOrder={-10} frustumCulled={false}>
        <sphereGeometry args={[10, 40, 24]} />
      </mesh>
      <hemisphereLight args={[a.hemiSky, a.hemiGround, a.hemi]} />
      {([0, 1] as const).map((i) => (
        <directionalLight
          key={`${quality}${i}${a.sunPower > 0}`}
          ref={(l) => {
            lights.current[i] = l;
            if (l) l.shadow.camera = shadowCamera(i);
          }}
          color={a.sun}
          // With shadows on, the shaders fold both into the first; see sunlight.ts
          intensity={i ? 0 : a.sunPower}
          castShadow={quality !== "low" && a.sunPower > 0}
          shadow-mapSize={quality === "high" ? [2048, 2048] : [1536, 1536]}
          shadow-bias={0}
          shadow-normalBias={CASCADES[i].lift}
        />
      ))}
      {shown && <Environment key={shown} frames={1} resolution={256} near={0.1} far={60}>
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
      </Environment>}
    </>
  );
}
