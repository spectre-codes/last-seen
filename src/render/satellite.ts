// NASA's satellite picture of that place on that day (scripts/build_clouds.py): where the clouds were. Their height,
// their fine shape and the night light on them are ours (src/render/above.ts). Also the noise that foam and dirt use.
import * as THREE from 'three';
import { Pass, target } from './pass.ts';

export interface SatMeta { date: string; lat: number; lon: number; near: number; wide: number }
/** The two pictures, and for each: its middle (km east and north of the last seen point), 1 / width, 1 / height. */
export interface SatMaps { near: THREE.Texture; wide: THREE.Texture; nearAt: THREE.Vector4; wideAt: THREE.Vector4 }

export function satMaps(meta: SatMeta, near: THREE.Texture, wide: THREE.Texture, lat0: number, lon0: number): SatMaps {
  for (const t of [near, wide]) {
    t.colorSpace = THREE.NoColorSpace;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.anisotropy = 4;
  }
  const KM = 111.195;
  const east = KM * Math.cos((lat0 * Math.PI) / 180);
  const at = (deg: number): THREE.Vector4 => new THREE.Vector4((meta.lon - lon0) * east, (meta.lat - lat0) * KM, 1 / (deg * east), 1 / (deg * KM));
  return { near, wide, nearAt: at(meta.near), wideAt: at(meta.wide) };
}

const NOISE2D = /* glsl */ `
in vec2 vUv; layout(location = 0) out vec4 o;
uvec3 h3(uvec3 v) { v = v * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; return v; }
float n2(vec2 p, int per, uint s) {
  ivec2 i = ivec2(floor(p)); vec2 f = fract(p); vec2 w = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float r = 0.0;
  for (int y = 0; y < 2; y++) for (int x = 0; x < 2; x++) {
    ivec2 q = (i + ivec2(x, y)) % per;
    vec2 g = vec2(h3(uvec3(uint(q.x), uint(q.y), s)).xy) / 2147483648.0 - 1.0;
    r += dot(normalize(g + 1e-4), f - vec2(x, y)) * (x == 0 ? 1.0 - w.x : w.x) * (y == 0 ? 1.0 - w.y : w.y);
  }
  return r;
}
float fbm(vec2 uv, int per, int oct, uint s) {
  float a = 0.5, r = 0.0, t = 0.0;
  for (int i = 0; i < oct; i++) { r += a * n2(uv * float(per), per, s + uint(i)); t += a; a *= 0.55; per *= 2; }
  return clamp(0.5 + 0.85 * r / t, 0.0, 1.0);
}
void main() { o = vec4(fbm(vUv, 5, 6, 1u), fbm(vUv, 6, 6, 21u), fbm(vUv, 4, 5, 41u), fbm(vUv, 8, 5, 61u)); }`;

/** Four fields of noise that repeat at the edges, 512 x 512. */
export function coverNoise(renderer: THREE.WebGLRenderer): THREE.Texture {
  const rt = target(512, 512, { type: THREE.UnsignedByteType, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  new Pass(NOISE2D, {}).render(renderer, rt);
  return rt.texture;
}
