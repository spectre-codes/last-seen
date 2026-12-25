// Clouds seen from above: NASA's satellite picture of that place on that day (scripts/build_clouds.py), given height,
// low sunlight, shadows and a little fine structure below the picture's 240 m detail. Also the noise the sea's foam uses.
import * as THREE from 'three';
import { ATMO_GLSL, SUNLIGHT_GLSL, type Atmosphere } from './atmosphere.ts';
import { Pass, target, uni, type Uniforms } from './pass.ts';

export interface SatMeta { date: string; lat: number; lon: number; near: number; wide: number }

/** Needs uSun. Ground positions are km east and km south of the last seen point. */
export const SAT_GLSL = /* glsl */ `
const vec3 HIGH_AIR = vec3(0.50, 0.40, 0.36);   // a clearer, darker air than the model's, so that the sea keeps its depth from above
uniform sampler2D uSatNear, uSatWide, uCover;
uniform vec4 uSatN, uSatW;     // middle (km east, km north), 1 / width, 1 / height of each picture
uniform vec4 uGapLine;         // the stretch of sea that has to be seen: from, to (km east, km south)
uniform vec4 uGapSize;         // clear within, whole again beyond (km), share of cloud left inside
uniform float uSatOn;
float satRaw(vec2 km, float lod) {
  vec2 p = vec2(km.x, -km.y);
  vec2 a = (p - uSatN.xy) * uSatN.zw + 0.5, b = (p - uSatW.xy) * uSatW.zw + 0.5;
  vec2 ea = min(a, 1.0 - a), eb = min(b, 1.0 - b);
  float near_ = smoothstep(0.0, 0.08, min(ea.x, ea.y));
  float c = near_ < 1.0 ? textureLod(uSatWide, b, max(0.0, lod - 1.67)).r * smoothstep(0.0, 0.10, min(eb.x, eb.y)) : 0.0;
  if (near_ > 0.0) c = mix(c, textureLod(uSatNear, a, lod).r, near_);
  return c * c;
}
float satGap(vec2 km) {
  if (uGapSize.y <= 0.0) return 1.0;
  vec2 d = uGapLine.zw - uGapLine.xy;
  float t = clamp(dot(km - uGapLine.xy, d) / max(dot(d, d), 1e-6), 0.0, 1.0);
  float ragged = (texture(uCover, km / 61.0 + 0.7).b - 0.5) * 0.9 * uGapSize.y;
  return mix(uGapSize.z, 1.0, smoothstep(uGapSize.x, uGapSize.y, distance(km, uGapLine.xy + t * d) + ragged));
}
float satCloud(vec2 km, float lod) {
  float c = satRaw(km, lod);
  if (c <= 0.001) return 0.0;
  float n = texture(uCover, km / 3.7).g * 0.5 + texture(uCover, km / 1.3 + 0.3).a * 0.3 + texture(uCover, km / 0.47 + 0.6).r * 0.2;
  c = clamp(c + (n - 0.5) * 1.5 * sqrt(c) * (1.0 - c) * exp2(-lod), 0.0, 1.0);
  return c * satGap(km);
}
// Bright cloud is thick cloud. How high its top stands, km: a guess with the right order of size, the same everywhere.
float satTop(float c) { return 0.8 + 5.2 * c * sqrt(c); }
float satHeight(vec2 km, float lod) { return satTop(satRaw(km, max(lod, 3.0)) * satGap(km)); }
float satShade(vec2 km) {      // share of sunlight that gets past the clouds to the water at km
  if (uSatOn <= 0.0 || uSun.y < 0.02) return 1.0;
  vec2 step_ = uSun.xz / max(uSun.y, 0.08);
  float s = 0.0;
  for (int i = 0; i < 4; i++) { float h = 0.7 + float(i) * 1.1; float c = satRaw(km + step_ * h, 2.0) * satGap(km + step_ * h); s = max(s, c * smoothstep(h - 0.7, h + 0.5, satTop(c))); }
  return 1.0 - 0.88 * uSatOn * smoothstep(0.02, 0.55, s);
}`;

const SHELL = /* glsl */ `
vec2 shell(float y, float dy, float h) {
  float r = RG + y, R = RG + h;
  float disc = r * r * (dy * dy - 1.0) + R * R;
  if (disc < 0.0) return vec2(-1.0);
  float s = sqrt(disc);
  return vec2(-r * dy - s, -r * dy + s);
}`;

/** Light and see-through of the satellite clouds along a view ray from high up. */
export const SAT_VIEW_GLSL = /* glsl */ `${ATMO_GLSL}${SUNLIGHT_GLSL}${SHELL}
uniform vec2 uCloudAt; uniform sampler2D uSkyLow; uniform float uCold;
vec4 satFrom(vec3 eye, vec3 d, float pix) {
  vec2 g = shell(eye.y, d.y, 0.0);
  if (g.x <= 0.0) return vec4(0.0, 0.0, 0.0, 1.0);
  float lod = clamp(log2(g.x * pix / max(0.25, -d.y) / 0.24), 0.0, 7.0);
  // Find where the ray meets the tops: start from the highest they can be and walk down.
  float t = shell(eye.y, d.y, 6.0).x;
  for (int i = 0; i < 5; i++) {
    vec3 q = eye + d * t;
    t = mix(t, shell(eye.y, d.y, satHeight(uCloudAt + q.xz, lod)).x, 0.72);
  }
  vec2 km = uCloudAt + (eye + d * t).xz;
  float c = satCloud(km, lod);
  if (c <= 0.004) return vec4(0.0, 0.0, 0.0, 1.0);
  float h = satTop(satRaw(km, max(lod, 1.0)) * satGap(km));
  // Relief: the picture's own brightness read as height, broad shapes and fine ones together.
  float e = max(0.30, 0.24 * exp2(lod) * 1.2), L1 = max(lod, 1.0);
  vec2 dx = vec2(e, 0.0);
  vec2 s1 = vec2(satCloud(km + dx, L1) - satCloud(km - dx, L1), satCloud(km + dx.yx, L1) - satCloud(km - dx.yx, L1)) / (2.0 * e);
  float E = e * 6.0;
  vec2 DX = vec2(E, 0.0);
  vec2 s2 = vec2(satHeight(km + DX, lod + 2.0) - satHeight(km - DX, lod + 2.0), satHeight(km + DX.yx, lod + 2.0) - satHeight(km - DX.yx, lod + 2.0)) / (2.0 * E);
  vec3 n = normalize(vec3(-s1.x * 0.9 - s2.x * 1.2, 1.0, -s1.y * 0.9 - s2.y * 1.2));
  // Higher cloud towards the Sun throws its shadow on this one.
  vec2 dir = uSun.xz / max(uSun.y, 0.08);
  float dark = 0.0;
  for (int i = 1; i < 5; i++) { float up = float(i * i) * 0.22; dark = max(dark, smoothstep(0.0, 1.3, satHeight(km + dir * up, 3.0) - (h + up))); }
  vec3 up_ = normalize(eye + d * t + vec3(0.0, RG, 0.0));
  float mu = max(dot(up_, uSun), 0.02);
  vec3 sun = toSun(RG + 6.0, mu);
  // From above, one thing only may be warm. The low Sun's colour is taken out of the clouds, not its brightness.
  float lum = dot(sun, vec3(0.2126, 0.7152, 0.0722));
  sun = mix(sun, lum * vec3(0.90, 1.0, 1.14), uCold);
  float face = max(dot(n, uSun), 0.0) / max(uSun.y, 0.2);
  float edge = 1.0 - smoothstep(0.05, 0.6, c);            // thin edges pass light on
  vec3 sky = PI * textureLod(uSkyLow, vec2(0.7, 0.9), 0.0).rgb * vec3(0.8, 1.0, 1.25);
  vec3 col = sun * mu * (0.10 + 0.62 * min(face, 1.8) + 0.18 * edge) * (1.0 - 0.86 * dark) / PI * 1.9 + sky * (0.10 + 0.20 * n.y);
  float a = smoothstep(0.0, 0.42, c);
  return vec4(col * a, 1.0 - a);
}`;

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

export class Satellite {
  readonly u: Uniforms;
  private readonly cover = target(512, 512, { type: THREE.UnsignedByteType, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });

  constructor(renderer: THREE.WebGLRenderer, atmo: Atmosphere, sun: THREE.IUniform<THREE.Vector3>, meta: SatMeta, near: THREE.Texture, wide: THREE.Texture, lat0: number, lon0: number) {
    new Pass(NOISE2D, {}).render(renderer, this.cover);
    for (const t of [near, wide]) {
      t.colorSpace = THREE.NoColorSpace;
      t.generateMipmaps = true;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.anisotropy = 4;
    }
    const KM = 111.195;
    const east = KM * Math.cos((lat0 * Math.PI) / 180);
    const at = (deg: number): THREE.Vector4 => new THREE.Vector4((meta.lon - lon0) * east, (meta.lat - lat0) * KM, 1 / (deg * east), 1 / (deg * KM));
    this.u = {
      uTrans: uni(atmo.trans.texture), uSun: sun, uSkyLow: uni(atmo.sea.rt.textures[0]), uCover: uni(this.cover.texture),
      uSatNear: uni(near), uSatWide: uni(wide), uSatN: uni(at(meta.near)), uSatW: uni(at(meta.wide)),
      uGapLine: uni(new THREE.Vector4()), uGapSize: uni(new THREE.Vector4()), uSatOn: uni(0), uCloudAt: uni(new THREE.Vector2()), uCold: uni(1),
    };
  }

  /** Thins the clouds along a stretch of sea. Points in km east and north. */
  gap(a: readonly [number, number], b: readonly [number, number], inner: number, outer: number, left: number): void {
    this.u.uGapLine.value.set(a[0], -a[1], b[0], -b[1]);
    this.u.uGapSize.value.set(inner, outer, left, 0);
  }
}
