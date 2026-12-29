import { useEffect, useState } from "react";
import * as THREE from "three";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";
import type { TimeOfDay } from "@apex/shared";
import { U } from "./atmosphere";
import data from "./pbr-data.json";

const skies = new Map<TimeOfDay, Promise<THREE.DataTexture>>();

function loadSky(tod: TimeOfDay) {
  let p = skies.get(tod);
  if (!p) {
    p = new HDRLoader().loadAsync(`/sky/${tod}.hdr`).then((t) => {
      t.wrapS = THREE.RepeatWrapping;
      // Blurred levels stand in for rough reflections on the sea
      t.generateMipmaps = true;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.needsUpdate = true;
      return t;
    });
    p.catch(() => skies.delete(tod));
    skies.set(tod, p);
  }
  return p;
}

/** The time of day whose sky photo is on the dome. Lags the setting while a new one downloads. */
export function useSky(tod: TimeOfDay) {
  const [shown, setShown] = useState<TimeOfDay | null>(null);
  useEffect(() => {
    let on = true;
    loadSky(tod).then((t) => {
      if (!on) return;
      U.uSky.value = t;
      U.uSkyTurn.value = data.skies[tod].turn;
      setShown(tod);
    }, () => on && setShown(tod));
    return () => void (on = false);
  }, [tod]);
  return shown;
}
