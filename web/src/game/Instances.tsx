"use client";
import { useLayoutEffect, useMemo, useRef } from "react";
import type * as THREE from "three";
import { fillInstances, type Place } from "./geo";

interface Props {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  places: Place[];
  castShadow?: boolean;
  receiveShadow?: boolean;
  /** 1 = left out of the wet-road reflection */
  layer?: number;
}

const CELL = 320;

/**
 * Static instances, split into map cells. Three culls an InstancedMesh as a whole,
 * so without the split every pass would draw the entire city.
 */
export function Instances({ places, ...rest }: Props) {
  const cells = useMemo(() => {
    const m = new Map<string, Place[]>();
    for (const p of places) {
      const k = `${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}`;
      const list = m.get(k);
      if (list) list.push(p);
      else m.set(k, [p]);
    }
    return [...m];
  }, [places]);
  return cells.map(([k, list]) => <Cell key={`${k}:${list.length}`} places={list} {...rest} />);
}

function Cell({ geometry, places, material, castShadow, receiveShadow, layer = 0 }: Props) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    if (!ref.current) return;
    fillInstances(ref.current, places);
    ref.current.layers.set(layer);
  }, [places, layer]);
  return <instancedMesh ref={ref} args={[geometry, material, places.length]} castShadow={castShadow} receiveShadow={receiveShadow} />;
}
