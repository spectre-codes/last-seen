// The sea from above at night: clouds, water, the glow of the model runs, the searched water and the two lights.
// Look and shader code: look v3 (../look_v3), written by Duet for this project. Every place, count, route and cloud
// position in it is replaced by the app's own data. Axes here: x east, y north, z up, kilometres.
import * as THREE from 'three';
import { Pass, target, uni, type Uniforms } from './pass.ts';
import type { SatMaps } from './satellite.ts';
import { mulberry32 } from '../model/cloud.ts';

const KM_PER_M = 1e-3;

const COMMON = /* glsl */ `
precision highp sampler3D;
uniform vec3 uCam, uF, uR, uU; uniform vec2 uRes; uniform float uTan, uTime, uGlow, uLampI, uOwn, uDawn, uSunrise;
uniform vec2 uLamp, uDawnDir; uniform float uLook;   // 0: soft teal glow; 1: every run a speck on blue water
uniform sampler3D uN3; uniform sampler2D uN2, uDrift, uNear, uWide;
uniform vec4 uDriftAt;            // middle of the counting grid (km), 1 / its width, 1 / the count in its fullest cell
uniform vec4 uNearAt, uWideAt;    // the two satellite pictures: middle (km), 1 / width, 1 / height
uniform vec4 uGap; uniform vec2 uGapSize;
const float RE = 6371.0;
const vec3 TEAL = vec3(0.13, 0.50, 0.52), WARM = vec3(1.0, 0.50, 0.17);
vec3 ray(vec2 f) { vec2 s = (f / uRes * 2.0 - 1.0) * vec2(1.0, uRes.y / uRes.x) * uTan; return normalize(uF + s.x * uR + s.y * uU); }
// Distance along the ray to the shell h km above the sea. The eye stands straight above the origin of these axes.
float sph(vec3 d, float h) { float b = (RE + uCam.z) * d.z, q = (uCam.z - h) * (uCam.z + h + 2.0 * RE), D = b * b - q; return D < 0.0 ? -1.0 : -b - sqrt(D); }
// Share of the runs near p, 1 where they are thickest. Only the counted runs, nothing else.
float dens(vec2 p) { vec2 u = (p - uDriftAt.xy) * uDriftAt.z + 0.5; vec2 e = smoothstep(0.0, 0.04, u) * smoothstep(0.0, 0.04, 1.0 - u); return texture(uDrift, u).r * uDriftAt.w * e.x * e.y; }
// Clouds where the satellite saw them. fp: size of a pixel on the ground, km, as a power of two.
float cov(vec2 p, float fp) {
  vec2 a = (p - uNearAt.xy) * uNearAt.zw, b = (p - uWideAt.xy) * uWideAt.zw;
  float in_ = 1.0 - smoothstep(0.40, 0.47, max(abs(a.x), abs(a.y)));
  float c = 0.0;
  if (in_ > 0.0) c = textureLod(uNear, a + 0.5, max(0.0, fp + 2.07)).r * in_;
  if (in_ < 1.0) c += textureLod(uWide, b + 0.5, max(0.0, fp + 0.40)).r * (1.0 - in_) * (1.0 - smoothstep(0.40, 0.49, max(abs(b.x), abs(b.y))));
  return c;
}
// Thinned along the drift, so that the water in question can be seen.
float keep(vec2 p) {
  vec2 d = uGap.zw - uGap.xy; float t = clamp(dot(p - uGap.xy, d) / max(dot(d, d), 1e-4), 0.0, 1.0);
  float ragged = (texture(uN2, p / 71.0).x - 0.5) * 16.0;
  return smoothstep(uGapSize.x, uGapSize.y, distance(p, uGap.xy + t * d) + ragged);
}
float awake(vec2 dir) { return 0.35 + 0.65 * pow(0.5 + 0.5 * dot(normalize(dir + 1e-6), uDawnDir), 2.0); }
// The haze at the horizon: the faint glow of the night air, and the first light.
float toward(vec2 dir) { return pow(max(0.0, dot(normalize(dir + 1e-6), uDawnDir)), 5.0); }
vec3 haze(vec3 d) { return vec3(0.0072, 0.0150, 0.0235) + uDawn * awake(d.xy) * vec3(0.046, 0.070, 0.094) + uSunrise * toward(d.xy) * vec3(0.30, 0.135, 0.050); }
// 1 in the last shot, 5 km up, where one looks along the clouds instead of down on them: the night air is thicker that way.
float along() { return uLook * (1.0 - smoothstep(5.0, 18.0, uCam.z)); }
`;

const CLOUDS = /* glsl */ `${COMMON}
uniform int uSteps; layout(location = 0) out vec4 o;
const float B0 = 0.9, TH = 3.5;   // cloud base and depth in km: ours, the picture does not tell
#define NZ(Q, L, ch) textureLod(uN2, (Q) / (L), max(0.0, pl + log2(512.0 / (L)))).ch
float topo(vec2 p, float pl) {
  float br = cov(p, max(pl, 2.4));
  if (br < 0.012) return 0.0;
  float K = keep(p); if (K < 0.01) return 0.0;
  vec2 w = vec2(NZ(p, 47.0, x), NZ(p + 9.0, 53.0, y)) - 0.5; vec2 P = p + w * 3.0;
  float cv = (cov(P, pl + 0.6) * 0.62 + br * 0.58) * K; if (cv < 0.03) return 0.0;
  vec2 A = mat2(0.80, 0.60, -0.60, 0.80) * P, B = mat2(0.28, 0.96, -0.96, 0.28) * P, D = mat2(-0.71, 0.71, -0.71, -0.71) * P;
  float n1 = NZ(A, 38.0, y) - 0.5, n2 = NZ(B, 14.0, x) - 0.5, n3 = NZ(D, 5.2, z) - 0.5, n4 = NZ(A + 3.0, 2.1, x) - 0.5;
  float n = n1 * 0.85 + n2 * 0.74 + n3 * 0.30 + n4 * 0.10;
  float r = cv * 1.25 - 0.20 + n * (0.50 + 0.75 * cv), h = clamp(r, 0.0, 1.0);
  // Where the cover is thick, r lies above 1 nearly everywhere, and the limit would cut all tops to one flat plate.
  // There the height bends towards the limit instead, so that hills and hollows stay.
  float thick = smoothstep(0.72, 1.0, cv);
  if (thick > 0.0) {
    // Large hills first; the small ones come in groups, or their pattern would be seen to repeat towards the horizon.
    float hills = NZ(B + 21.0, 83.0, z) - 0.5, some = smoothstep(-0.16, 0.20, hills + n1 * 0.6);
    float q = r - 0.10 + (hills * 1.05 + n1 * 0.55 + n2 * 0.75 + n3 * mix(-0.05, 0.55, some) + n4 * 0.22) * thick;
    // No hollow goes down to the sea: the cover stays as closed as the satellite saw it.
    h = mix(h, q < 0.40 ? max(q, 0.26) : 0.40 + 0.66 * (1.0 - exp((0.40 - q) / 0.66)), thick);
  }
  // A small cloud is a low one with a round top: its sides follow a circle, so that no top ends in a point.
  float cap = mix(0.12, 0.70, smoothstep(0.16, 0.85, cv)), x = min(h / cap, 1.0), low = cap * sqrt(x * (2.0 - x));
  // For the last shot, 5 km up, the clouds are drawn flatter so that the horizon stays open.
  return mix(low, h * (1.45 - 0.45 * h) * 0.92, smoothstep(0.55, 0.95, cv)) * mix(1.0, mix(0.42, 1.0, smoothstep(5.0, 18.0, uCam.z)), uLook);
}
float den(vec3 p, float h, float pl, out float tp) {
  float hh = (h - B0) / TH; tp = 0.0; if (hh < 0.0 || hh > 1.0) return 0.0;
  float l3 = max(0.0, pl + log2(64.0 / 2.6));
  vec2 nn = textureLod(uN3, vec3(p.xy / 2.6, h / 2.0), l3).rg;
  // Sideways push that changes with height: a cloud leans and bulges, it is not a cut-out standing on edge.
  tp = topo(p.xy + (nn - 0.5) * 0.9 * smoothstep(0.02, 0.35, hh), pl); if (tp <= hh * 0.8) return 0.0;
  float fi = textureLod(uN3, vec3(p.yx / 0.95 + 0.3, h / 0.8), max(0.0, pl + log2(64.0 / 0.95))).r;
  float e = (1.0 - nn.g) * 0.35 + nn.r * 0.50 + fi * 0.15;                   // thin torn edges
  float d = smoothstep(0.0, 0.05, hh) * (tp - hh) * 3.2 - e * 0.46 * (1.0 - smoothstep(0.2, 0.6, tp - hh)) + 0.10;
  return clamp(d * 2.6, 0.0, 1.0);
}
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
float ns(vec2 p) { p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
void main() {
  vec3 d = ray(gl_FragCoord.xy); float a = sph(d, B0 + TH), b = sph(d, B0);
  if (a < 0.0 && uCam.z > B0 + TH) { o = vec4(0.0, 0.0, 0.0, 1.0); return; }
  if (uCam.z < B0) {   // under the clouds: only what is overhead
    if (d.z <= 0.0) { o = vec4(0.0, 0.0, 0.0, 1.0); return; }
    float b_ = (RE + uCam.z) * d.z, q = (uCam.z - B0) * (uCam.z + B0 + 2.0 * RE); a = -b_ + sqrt(b_ * b_ - q); b = a + 60.0;
  }
  a = max(a, 0.0); if (b < 0.0) b = a + 140.0; b = min(b, a + 110.0);
  float far = 0.0, hit = 1e-5;   // how far off the cloud is that this ray meets
  float t = a, T = 1.0, N = float(uSteps), st = (b - a) / (N * 0.6); vec3 C = vec3(0.0);
  t += max(st, 0.10) * (0.35 * ign(gl_FragCoord.xy) + 0.65 * ns(gl_FragCoord.xy * 0.37));
  for (int i = 0; i < uSteps && t < b; i++) {
    vec3 q3 = d * t; float h = length(q3 + vec3(0.0, 0.0, RE + uCam.z)) - RE, pl = log2(max(t, 1.0) * uTan * 2.0 / uRes.x * 1.3), tp;
    vec3 p = vec3(uCam.xy + q3.xy, h);
    float q = den(p, h, pl, tp), dt = clamp(st, 0.07, 0.9);
    if (q > 0.004) {
      float hh = clamp((h - B0) / TH, 0.0, 1.0);
      // Starlight and a faint glow from the whole sky: depth under the top and higher cloud nearby darken it.
      float up = max(tp - hh, 0.0) * TH, s1 = topo(p.xy + vec2(-1.1, 0.7), pl), s2 = topo(p.xy + vec2(2.6, 1.2), pl + 1.0);
      float ao = clamp(1.0 - 1.5 * max(s1 - hh, 0.0) - 1.0 * max(s2 - hh, 0.0), 0.12, 1.0);
      vec3 L = (vec3(0.0300, 0.0440, 0.0590) + uDawn * vec3(0.040, 0.054, 0.068)) * (exp(-up * 1.15) * 0.94 + 0.06) * (0.30 + hh) * ao;
      // The side that faces the coming day catches more of it.
      float lee = clamp((tp - topo(p.xy + uDawnDir * 1.3, pl)) * 2.2, 0.0, 1.0);
      L += uDawn * vec3(0.070, 0.080, 0.092) * lee * (0.2 + hh);
      L += uSunrise * vec3(0.20, 0.095, 0.045) * lee * (0.2 + hh);
      L += mix(TEAL * 0.10, vec3(0.12, 0.42, 0.72) * 0.045, uLook) * uGlow * dens(p.xy) * exp(-hh * 4.0);
      float ld = length(p - vec3(uLamp, 0.05)); L += WARM * uLampI * 0.05 / (1.0 + ld * ld * 2.0);
      float al = 1.0 - exp(-q * dt * 2.6); far += T * al * t; hit += T * al; C += T * al * L; T *= 1.0 - al; if (T < 0.02) break;
    }
    t += dt * (q > 0.004 ? 0.75 : 1.15);
  }
  float k = along(), away = mix(a, far / hit, k), hz = 1.0 - exp(-pow(away / mix(420.0, 62.0, k), 1.5)); C = mix(C, haze(d) * (1.0 - T), hz);
  float gone = k * smoothstep(38.0, 96.0, away); C *= 1.0 - gone; T = mix(T, 1.0, gone);
  o = vec4(C, T);
}`;

const SEA = /* glsl */ `${COMMON}
uniform sampler2D uCl, uSearched, uW0, uW1; uniform vec2 uClRes; uniform vec3 uSearchedAt; uniform vec4 uTile, uPatchKm;
uniform vec2 uCut;                // how much of the visitor's and of the app's searched water shows
uniform vec2 uPool;
layout(location = 0) out vec4 o;
void main() {
  vec3 d = ray(gl_FragCoord.xy), C; float t = sph(d, 0.0);
  if (t > 0.0) {
    vec2 p = uCam.xy + d.xy * t; float px = t * uTan * 2.0 / uRes.x;
    vec4 n1 = texture(uN2, p / 410.0), n2 = texture(uN2, p / 133.0 + n1.xy * 0.3);
    float f = pow(clamp(1.0 + d.z, 0.0, 1.0), 5.0);
    // From low down the real waves of the sea below; higher up they shrink into a fine grain; from high up it is gone.
    float fd = exp(-px * 9.0); vec2 e = vec2(0.05, 0.0);
    #define SW(Q) (texture(uN2, (Q) * vec2(0.10, 0.17) + uTime * vec2(0.0009, 0.0016)).x * 0.6 + texture(uN2, (Q).yx * vec2(0.29, 0.21) - uTime * vec2(0.0021, 0.0012)).y * 0.4)
    float h0 = SW(p); vec2 gN = vec2(SW(p + e.xy) - h0, SW(p + e.yx) - h0) * fd; float rel = clamp(gN.x * 0.5 + gN.y, -0.12, 0.12);
    float low = exp(-px * 260.0);
    if (low > 0.01) {
      vec2 off = d.xy * t, w = vec2(off.x, -off.y);
      vec2 m = texture(uW0, w * uPatchKm.xy + uTile.xy).xy + texture(uW1, w * uPatchKm.zw + uTile.zw).xy;
      rel = mix(rel, clamp(dot(m, vec2(0.35, -0.90)) * 1.1, -0.13, 0.16), low);
    }
    float wind = smoothstep(0.30, 0.75, n2.z * 0.6 + n1.x * 0.4);
    C = (vec3(0.0011, 0.0032, 0.0062) + uDawn * vec3(0.0030, 0.0062, 0.0095)) * (1.0 + 0.35 * (wind - 0.5));
    C += (vec3(0.0085, 0.0135, 0.0185) + uDawn * vec3(0.020, 0.030, 0.040) * awake(d.xy) + uSunrise * toward(d.xy) * vec3(0.20, 0.092, 0.036)) * f * (0.75 + 0.5 * wind);
    C *= 1.0 + mix(7.0, 3.0, clamp(uSunrise + 0.3 * uDawn, 0.0, 1.0)) * rel;
    C *= 1.0 - 0.45 * smoothstep(0.2, 0.8, cov(p + vec2(0.4, 0.2), 1.0) * keep(p));
    // Water that has been looked at: 2 km to each side of the boat. The waves break its edge up.
    vec2 su = (p + (vec2(texture(uN2, p / 21.0).x, texture(uN2, p.yx / 23.0 + 0.3).y) - 0.5) * 1.15 + vec2(0.35, 0.9) * clamp(rel * 3.0, -0.35, 0.35) - uSearchedAt.xy) * uSearchedAt.z + 0.5;
    vec2 seen = all(greaterThan(su, vec2(0.0))) && all(lessThan(su, vec2(1.0))) ? texture(uSearched, su).rg : vec2(0.0);
    vec2 left_ = 1.0 - uCut * smoothstep(0.08, 0.74, seen);
    if (uOwn > 0.0) {
      float ro = length(p - uPool);
      vec3 lit = (C * 1.15 + vec3(0.0084, 0.0174, 0.0232) * exp(-ro * ro / 4200.0) * (0.70 + 0.55 * wind) * (1.0 + 4.6 * rel)) * mix(0.16, 1.0, left_.x);
      C = mix(C, lit, uOwn);
    }
    C *= mix(0.30, 1.0, left_.y);   // searched water goes dark, the coming day on it too
    if (uGlow > 0.0) {
      // The glow. Brightness only from the count; the runs that end in searched water are taken out of it.
      float g = dens(p);
      if (g > 0.002) { float b = pow(g, 1.35); vec3 gc = mix(vec3(0.020, 0.13, 0.20), TEAL, smoothstep(0.0, 0.7, b)) * 0.115 * (1.0 + 3.0 * rel), bc = mix(vec3(0.008, 0.050, 0.140), vec3(0.045, 0.200, 0.330), smoothstep(0.0, 0.8, b)) * 0.122 * (1.0 + 6.0 * rel); C += mix(gc, bc, uLook) * b * uGlow * left_.y; }
    }
    vec2 l = p - uLamp; float ld = dot(l, l); C += WARM * uLampI * (0.050 / (1.0 + ld * 14.0) + 0.0042 / (1.0 + ld * 0.7)) * (1.0 + 6.0 * rel);
    if (uLook > 0.0) {   // the lamp's broken reflection, towards the eye
      vec2 dv = normalize(uCam.xy - uLamp), lp = p - uLamp; float al = dot(lp, dv), pe = dot(lp, vec2(-dv.y, dv.x));
      C += WARM * uLampI * uLook * 0.055 * smoothstep(-0.1, 0.25, al) * exp(-max(al, 0.0) / 1.7) * exp(-pe * pe / (0.03 + 0.05 * max(al, 0.0))) * max(0.0, 0.35 + 13.0 * rel);
    }
    float hz = 1.0 - exp(-pow(t / mix(470.0, 150.0, along()), 1.7)); C = mix(C, haze(d), hz);
  } else {
    float e = (asin(d.z) + acos(RE / (RE + uCam.z))) * 57.2958; e = max(e, 0.0);
    C = vec3(0.0100, 0.0215, 0.0310) * exp(-e / 0.8) + vec3(0.0040, 0.0078, 0.0092) * exp(-e / 6.0) + vec3(0.0004, 0.0006, 0.0011);
    C += uDawn * awake(d.xy) * (vec3(0.044, 0.068, 0.092) * exp(-e / 5.0) + vec3(0.010, 0.019, 0.032) * exp(-e / 22.0));
    C += uSunrise * toward(d.xy) * (vec3(0.44, 0.185, 0.060) * exp(-e / 2.2) + vec3(0.10, 0.055, 0.035) * exp(-e / 9.0));
  }
  vec2 uv = gl_FragCoord.xy / uRes, k = 1.0 / uClRes; vec4 cl = vec4(0.0); float cw = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { float w = x == 0 && y == 0 ? 1.0 : (x * y == 0 ? 0.72 : 0.5); cl += texture(uCl, uv + vec2(x, y) * k * 1.05) * w; cw += w; }
  cl /= cw;
  C = C * cl.a + cl.rgb;
  o = vec4(C, 1.0);
}`;

const BLUR = /* glsl */ `uniform sampler2D uT; uniform vec2 uD; in vec2 vUv; layout(location = 0) out vec4 o;
void main() { vec3 c = vec3(0.0); float s = 0.0; for (int i = -6; i <= 6; i++) { float w = exp(-float(i * i) / 14.0); c += min(texture(uT, vUv + uD * float(i)).rgb, vec3(3.0)) * w; s += w; } o = vec4(c / s, 1.0); }`;

/** Four fields of soft noise that repeat at the edges. */
function noise2(n: number): THREE.DataTexture {
  const rnd = mulberry32(7);
  const o = new Uint8Array(n * n * 4);
  [4, 8, 3, 16].forEach((first, c) => {
    const f = new Float32Array(n * n);
    let am = 1;
    for (let per = first; per <= n / 2; per *= 2) {
      const g = Float32Array.from({ length: per * per }, rnd);
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const fx = (x / n) * per, fy = (y / n) * per, ix = fx | 0, iy = fy | 0;
        let u = fx - ix, v = fy - iy;
        u = u * u * u * (u * (u * 6 - 15) + 10);
        v = v * v * v * (v * (v * 6 - 15) + 10);
        const jx = (ix + 1) % per, jy = (iy + 1) % per;
        f[y * n + x] += am * ((g[iy * per + ix] * (1 - u) + g[iy * per + jx] * u) * (1 - v) + (g[jy * per + ix] * (1 - u) + g[jy * per + jx] * u) * v);
      }
      am *= 0.52;
    }
    spreadOut(f, (i, v) => { o[i * 4 + c] = v; });
  });
  const t = new THREE.DataTexture(o, n, n, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.anisotropy = 4;
  return repeat(t);
}

/** Two fields in space: soft noise, and rounded cells for the bulges of a cloud. */
function noise3(n: number): THREE.Data3DTexture {
  const rnd = mulberry32(11);
  const f = new Float32Array(n ** 3);
  const w = new Float32Array(n ** 3);
  let am = 1;
  for (let per = 4; per <= 32; per *= 2, am *= 0.55) {
    const g = Float32Array.from({ length: per ** 3 }, rnd);
    const G = (x: number, y: number, z: number): number => g[(z % per) * per * per + (y % per) * per + (x % per)];
    for (let z = 0, at = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++, at++) {
      const a = (x / n) * per, b = (y / n) * per, c = (z / n) * per, i = a | 0, j = b | 0, k = c | 0;
      let u = a - i, v = b - j, q = c - k;
      u *= u * (3 - 2 * u); v *= v * (3 - 2 * v); q *= q * (3 - 2 * q);
      const l = (p: number, r: number, s: number): number => p + (r - p) * s;
      f[at] += am * l(l(l(G(i, j, k), G(i + 1, j, k), u), l(G(i, j + 1, k), G(i + 1, j + 1, k), u), v), l(l(G(i, j, k + 1), G(i + 1, j, k + 1), u), l(G(i, j + 1, k + 1), G(i + 1, j + 1, k + 1), u), v), q);
    }
  }
  for (const [per, amp] of [[5, 0.55], [10, 0.28], [20, 0.17]]) {
    const c = Float32Array.from({ length: per ** 3 * 3 }, rnd);
    for (let z = 0, at = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++, at++) {
      const a = (x / n) * per, b = (y / n) * per, e = (z / n) * per, i = a | 0, j = b | 0, k = e | 0;
      let m = 9;
      for (let dz = -1; dz < 2; dz++) for (let dy = -1; dy < 2; dy++) for (let dx = -1; dx < 2; dx++) {
        const q = 3 * (((k + dz + per) % per) * per * per + ((j + dy + per) % per) * per + ((i + dx + per) % per));
        const D = (i + dx + c[q] - a) ** 2 + (j + dy + c[q + 1] - b) ** 2 + (k + dz + c[q + 2] - e) ** 2;
        if (D < m) m = D;
      }
      w[at] += amp * (1 - Math.min(1, Math.sqrt(m)));
    }
  }
  const o = new Uint8Array(n ** 3 * 2);
  spreadOut(f, (i, v) => { o[i * 2] = v; });
  spreadOut(w, (i, v) => { o[i * 2 + 1] = v; });
  const t = new THREE.Data3DTexture(o, n, n, n);
  t.format = THREE.RGFormat;
  t.type = THREE.UnsignedByteType;
  t.unpackAlignment = 1;
  t.wrapR = THREE.RepeatWrapping;
  return repeat(t);
}

function spreadOut(f: Float32Array, put: (i: number, v: number) => void): void {
  let lo = Infinity, hi = -Infinity;
  for (const v of f) { if (v < lo) lo = v; if (v > hi) hi = v; }
  for (let i = 0; i < f.length; i++) put(i, (255 * (f[i] - lo)) / (hi - lo));
}

function repeat<T extends THREE.Texture>(t: T): T {
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** What is lit and by how much. All strengths 0..1 unless noted. */
export interface AboveLight {
  /** The model runs. */ glow: number;
  /** The missing boat's lamp or the real position, km, and its strength. */ lamp: readonly [number, number]; lampI: number;
  /** The search boat's small cold light. */ boat: readonly [number, number]; boatI: number;
  /** The even light on the water in the visitor's own search, and where it is centred. */ own: number; pool: readonly [number, number];
  /** How much of the visitor's and of the app's searched water shows. */ cut: readonly [number, number];
  /** 0: the soft glow; 1: every run is a speck of light. */ look?: number;
  /** First light at the horizon, cold. */ dawn: number;
  /** The Sun about to come up: the one warm sky in the film. */ sunrise: number;
  /** Where the clouds are opened so that the water can be seen: from, to, and how far round that line, km. */
  gap: readonly [number, number, number, number]; gapSize: readonly [number, number];
}

export class Above {
  readonly u: Uniforms;
  readonly out = target(4, 4);
  readonly bloom = target(4, 4);
  /** Size of the cloud picture against the full one, and the most steps along a ray. */
  cloudScale = 0.6;
  steps = 150;
  private readonly half = target(4, 4);
  private readonly cloud = target(4, 4);
  private readonly clouds: Pass;
  private readonly sea: Pass;
  private readonly blur = new Pass(BLUR, { uT: uni(null), uD: uni(new THREE.Vector2()) });
  private readonly starScene = new THREE.Scene();

  constructor(sat: SatMaps) {
    this.u = {
      uCam: uni(new THREE.Vector3()), uF: uni(new THREE.Vector3()), uR: uni(new THREE.Vector3()), uU: uni(new THREE.Vector3()), uRes: uni(new THREE.Vector2()), uTan: uni(0.4),
      uTime: uni(0), uGlow: uni(0), uLampI: uni(0), uOwn: uni(0), uDawn: uni(0), uLamp: uni(new THREE.Vector2()), uDawnDir: uni(new THREE.Vector2(1, 0)),
      uN2: uni(noise2(512)), uN3: uni(noise3(64)), uDrift: uni(null), uDriftAt: uni(new THREE.Vector4()), uNear: uni(sat.near), uWide: uni(sat.wide), uNearAt: uni(sat.nearAt), uWideAt: uni(sat.wideAt),
      uGap: uni(new THREE.Vector4()), uGapSize: uni(new THREE.Vector2(10, 20)), uSteps: uni(150), uCl: uni(this.cloud.texture), uClRes: uni(new THREE.Vector2()),
      uSearched: uni(null), uSearchedAt: uni(new THREE.Vector3()), uCut: uni(new THREE.Vector2()), uPool: uni(new THREE.Vector2()), uSunrise: uni(0), uLook: uni(0),
      uW0: uni(null), uW1: uni(null), uTile: uni(new THREE.Vector4()), uPatchKm: uni(new THREE.Vector4()),
    };
    this.clouds = new Pass(CLOUDS, this.u);
    this.sea = new Pass(SEA, this.u);
  }

  /** The same real stars as at sea level. Here the clouds of this picture hide them. */
  addStars(table: THREE.BufferGeometry, spin: THREE.IUniform<THREE.Matrix3>): void {
    const stars = new THREE.Points(table, new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
      uniforms: { uSpin: spin, uCl: this.u.uCl, uRes: this.u.uRes, uDawn: this.u.uDawn, uSunrise: this.u.uSunrise },
      vertexShader: /* glsl */ `precision highp float; in vec4 star; uniform mat3 uSpin; uniform vec2 uRes; uniform float uDawn, uSunrise; out vec3 vCol;
        void main() {
          vec3 d = uSpin * star.xyz; vec4 p = projectionMatrix * viewMatrix * vec4(cameraPosition + d * 1000.0, 1.0);
          gl_Position = vec4(p.xy, 0.0, p.w);
          float bv = star.w - 10.0 * floor(star.w / 10.0 + 0.5), mag = floor(star.w / 10.0 + 0.5) * 0.1 - 2.0;
          float h = sqrt(max(0.0, 2.0 * cameraPosition.y / 6371000.0)), e = asin(d.y) + h;
          vCol = mix(vec3(0.72, 0.84, 1.15), vec3(1.2, 0.86, 0.62), clamp((bv + 0.2) / 1.7, 0.0, 1.0)) * 0.62 * pow(10.0, -0.32 * mag) * smoothstep(0.004, 0.10, e) * (1.0 - 0.85 * uDawn) * (1.0 - 0.9 * uSunrise);
          gl_PointSize = max(1.6, uRes.y / 560.0) * (mag < 1.0 ? 1.5 : 1.0);
        }`,
      fragmentShader: `precision highp float; in vec3 vCol; uniform sampler2D uCl; uniform vec2 uRes; layout(location = 0) out vec4 o;
        void main() { vec2 q = gl_PointCoord * 2.0 - 1.0; o = vec4(vCol * exp(-3.5 * dot(q, q)) * texture(uCl, gl_FragCoord.xy / uRes).a, 1.0); }`,
    }));
    stars.frustumCulled = false;
    this.starScene.add(stars);
  }
  /** The bearing of the Sun, radians: the day comes from there. */
  sunAt(az: number): void { this.u.uDawnDir.value.set(Math.sin(az), Math.cos(az)); }
  get cloudMap(): THREE.Texture { return this.cloud.texture; }

  resize(w: number, h: number): void {
    this.out.setSize(w, h);
    this.cloud.setSize(Math.max(2, Math.round(w * this.cloudScale)), Math.max(2, Math.round(h * this.cloudScale)));
    for (const t of [this.half, this.bloom]) t.setSize(Math.max(2, w >> 2), Math.max(2, h >> 2));
  }

  /** `cam` must already be pointed; `at` is the ground point under it, km. */
  render(r: THREE.WebGLRenderer, cam: THREE.PerspectiveCamera, at: { x: number; y: number }, time: number, l: AboveLight, marks: THREE.Scene, run: (name: string, f: () => void) => void): void {
    const u = this.u;
    const [X, Y, Z] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    cam.matrixWorld.extractBasis(X, Y, Z);
    // The page's axes are x east, y up, z south.
    const turn = (v: THREE.Vector3, k: number): [number, number, number] => [v.x * k, -v.z * k, v.y * k];
    u.uR.value.set(...turn(X, 1));
    u.uU.value.set(...turn(Y, 1));
    u.uF.value.set(...turn(Z, -1));
    u.uCam.value.set(at.x, at.y, cam.position.y * KM_PER_M);
    u.uTan.value = 1 / cam.projectionMatrix.elements[0];
    u.uTime.value = time;
    u.uSteps.value = this.steps;
    u.uGlow.value = l.glow;
    u.uLampI.value = l.lampI;
    u.uLamp.value.set(...l.lamp);
    u.uOwn.value = l.own;
    u.uPool.value.set(...l.pool);
    u.uCut.value.set(...l.cut);
    u.uDawn.value = l.dawn;
    u.uSunrise.value = l.sunrise;
    u.uLook.value = l.look ?? 0;
    u.uGap.value.set(...l.gap);
    u.uGapSize.value.set(...l.gapSize);
    u.uClRes.value.set(this.cloud.width, this.cloud.height);
    u.uRes.value.set(this.cloud.width, this.cloud.height);
    run('clouds', () => this.clouds.render(r, this.cloud));
    u.uRes.value.set(this.out.width, this.out.height);
    run('sea from above', () => {
      this.sea.render(r, this.out);
      r.render(this.starScene, cam);
      if (marks.children.some((m) => m.visible)) r.render(marks, cam);
      this.blur.u.uT.value = this.out.texture;
      this.blur.u.uD.value.set(5 / this.out.width, 0);
      this.blur.render(r, this.half);
      this.blur.u.uT.value = this.half.texture;
      this.blur.u.uD.value.set(0, 1.3 / this.half.height);
      this.blur.render(r, this.bloom);
    });
  }
}
