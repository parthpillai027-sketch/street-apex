import * as THREE from "three";
import { U } from "../atmosphere";

/**
 * Sun shadows in two maps: a sharp one round the camera and a wide one down the street.
 * Both only ever move in whole texels of their own grid and are read with a filter that is fixed to
 * that grid, so an edge stays exactly where it is while the camera drives past it.
 */

interface Cascade {
  /** half width across the sun, half height up the map, metres */
  half: [number, number];
  /** how far ahead of the camera the map is centred */
  ahead: number;
  /** lifts the sampled point off surfaces that cast, metres, so they do not shade themselves */
  lift: number;
}
export const CASCADES: [Cascade, Cascade] = [
  { half: [42, 21], ahead: 30, lift: 0.07 },
  { half: [190, 95], ahead: 140, lift: 0.3 },
];
const DEPTH = 420;

const right = new THREE.Vector3();
const above = new THREE.Vector3();
const focus = [new THREE.Vector2(), new THREE.Vector2()] as const;
const dir = new THREE.Vector3();

/** Centre each light on its patch of street, rounded to a whole texel. The basis is the one Three's lookAt will build. */
export function aim(lights: (THREE.DirectionalLight | null)[], camera: THREE.Camera) {
  const L = U.uLight.value;
  right.set(0, 1, 0).cross(L).normalize();
  above.copy(L).cross(right);
  const e = camera.matrixWorld.elements;
  dir.set(-e[8]!, 0, -e[10]!).normalize();
  CASCADES.forEach((c, i) => {
    const l = lights[i];
    if (!l) return;
    const x = e[12]! + dir.x * c.ahead;
    const z = e[14]! + dir.z * c.ahead;
    const tx = (2 * c.half[0]) / l.shadow.mapSize.x;
    const ty = (2 * c.half[1]) / l.shadow.mapSize.y;
    const u = Math.round((x * right.x + z * right.z) / tx) * tx;
    const v = Math.round((x * above.x + z * above.z) / ty) * ty;
    focus[i]!.set(u, v);
    // The point on the ground with those two coordinates
    const k = v / Math.hypot(above.x, above.z);
    const h = Math.hypot(above.x, above.z);
    l.target.position.set(right.x * u + (above.x / h) * k, 0, right.z * u + (above.z / h) * k);
    l.position.copy(l.target.position).addScaledVector(L, DEPTH / 2);
    l.target.updateMatrixWorld();
    l.updateMatrixWorld();
  });
}

/** Could something standing here, r metres round and up to h tall, throw a shadow into this map? */
export function reaches(i: 0 | 1, x: number, z: number, r: number, h: number) {
  const c = CASCADES[i];
  const v = x * above.x + z * above.z - focus[i].y;
  return Math.abs(x * right.x + z * right.z - focus[i].x) < c.half[0] + r && v < c.half[1] + r && v > -c.half[1] - r - h * above.y;
}

export const shadowCamera = (i: 0 | 1) => {
  const [w, h] = CASCADES[i].half;
  const cam = new THREE.OrthographicCamera(-w, w, h, -h, 1, DEPTH);
  cam.userData.cascade = i;
  return cam;
};

// ---- Shader side. Three draws one light per shadow map, so the pair is folded back into one sun here.

const SAMPLE = /* glsl */ `
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS == 2 && defined( SHADOWMAP_TYPE_PCF )
  // 5x5 tent in nine hardware-filtered taps. Weights come from where the point sits between texels, never from the screen.
  float sunTap( sampler2DShadow m, vec2 size, vec3 c ) {
    vec2 p = c.xy * size, b = floor( p + .5 ), f = p + .5 - b; b = ( b - .5 ) / size;
    vec3 wx = vec3( 4. - 3. * f.x, 7., 1. + 3. * f.x ), wy = vec3( 4. - 3. * f.y, 7., 1. + 3. * f.y );
    vec3 ox = vec3( ( 3. - 2. * f.x ) / wx.x - 2., ( 3. + f.x ) / 7., f.x / wx.z + 2. ) / size.x;
    vec3 oy = vec3( ( 3. - 2. * f.y ) / wy.x - 2., ( 3. + f.y ) / 7., f.y / wy.z + 2. ) / size.y;
    float s = 0.;
    s += wx.x * wy.x * texture( m, vec3( b + vec2( ox.x, oy.x ), c.z ) ) + wx.y * wy.x * texture( m, vec3( b + vec2( ox.y, oy.x ), c.z ) ) + wx.z * wy.x * texture( m, vec3( b + vec2( ox.z, oy.x ), c.z ) );
    s += wx.x * wy.y * texture( m, vec3( b + vec2( ox.x, oy.y ), c.z ) ) + wx.y * wy.y * texture( m, vec3( b + vec2( ox.y, oy.y ), c.z ) ) + wx.z * wy.y * texture( m, vec3( b + vec2( ox.z, oy.y ), c.z ) );
    s += wx.x * wy.z * texture( m, vec3( b + vec2( ox.x, oy.z ), c.z ) ) + wx.y * wy.z * texture( m, vec3( b + vec2( ox.y, oy.z ), c.z ) ) + wx.z * wy.z * texture( m, vec3( b + vec2( ox.z, oy.z ), c.z ) );
    return s / 144.;
  }
  float sunEdge( vec3 c ) { vec2 e = abs( c.xy * 2. - 1. ); return smoothstep( .5, .97, max( e.x, e.y ) ); }
  float sunShadow() {
    vec3 a = vDirectionalShadowCoord[ 0 ].xyz, b = vDirectionalShadowCoord[ 1 ].xyz;
    float far = sunEdge( a ), s = 0.;
    if ( far < 1. ) s += ( 1. - far ) * sunTap( directionalShadowMap[ 0 ], directionalLightShadows[ 0 ].shadowMapSize, a );
    if ( far > 0. ) { float out_ = sunEdge( b ); s += far * ( out_ < 1. ? mix( sunTap( directionalShadowMap[ 1 ], directionalLightShadows[ 1 ].shadowMapSize, b ), 1., out_ ) : 1. ); }
    return s;
  }
#endif
`;

const LOOP = /#if \( NUM_DIR_LIGHTS > 0 \) && defined\( RE_Direct \)/;
let patched = false;
/** Must run before the first material compiles. */
export function patchShadows() {
  if (patched) return;
  patched = true;
  const C = THREE.ShaderChunk as Record<string, string>;
  C.shadowmap_pars_fragment += SAMPLE;
  if (!LOOP.test(C.lights_fragment_begin!)) throw new Error("three's light loop has moved; update sunlight.ts");
  C.lights_fragment_begin = C.lights_fragment_begin!.replace(LOOP, `
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS == 2 && defined( SHADOWMAP_TYPE_PCF ) && defined( RE_Direct )
  getDirectionalLightInfo( directionalLights[ 0 ], directLight );
  if ( receiveShadow && dot( normal, directLight.direction ) > 0. ) directLight.color *= sunShadow();
  RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
#elif ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )`);
  // The ground never casts, so it needs no lift: shadows start exactly where a wheel or a foot meets it
  C.shadowmap_vertex = C.shadowmap_vertex!.replace(
    "shadowWorldNormal * directionalLightShadows[ i ].shadowNormalBias",
    "shadowWorldNormal * directionalLightShadows[ i ].shadowNormalBias * ( shadowWorldNormal.y > .85 && worldPosition.y < .24 ? 0. : 1. )",
  );
}
