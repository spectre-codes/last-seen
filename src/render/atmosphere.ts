// Physically based sky, valid from the wave tops to space.
// Method: S. Hillaire, "A Scalable and Production Ready Sky and Atmosphere Rendering Technique" (2020).
// The sky around a camera only depends on the angle above the horizon and the angle from the sun,
// so it is stored as a small table, split exactly at the horizon. The lower half holds the haze
// between the camera and the sea, which gives the sea its aerial perspective for free.
import * as THREE from 'three';
import { Pass, target, uni, type Uniforms } from './pass.ts';

export const EARTH_KM = 6371;

export const ATMO_GLSL = /* glsl */ `
const float PI = 3.14159265359;
const float RG = 6371.0;
const float RT = 6471.0;
const vec3 RAY_S = vec3(5.802, 13.558, 33.1) * 1e-3;
const float MIE_S = 3.996e-3 * 1.5;
const float MIE_E = 4.440e-3 * 1.5;
const vec3 OZO_A = vec3(0.650, 1.881, 0.085) * 1e-3;

float raySphereExit(float r, float mu, float R) { return -r * mu + sqrt(max(0.0, r * r * (mu * mu - 1.0) + R * R)); }
bool hitsGround(float r, float mu) { return mu < 0.0 && r * r * (mu * mu - 1.0) + RG * RG >= 0.0; }

vec2 transUv(float r, float mu) {
  float H = sqrt(RT * RT - RG * RG);
  float rho = sqrt(max(0.0, r * r - RG * RG));
  float d = max(0.0, raySphereExit(r, mu, RT));
  float dMin = RT - r;
  float dMax = rho + H;
  return vec2((d - dMin) / (dMax - dMin), rho / H);
}
void medium(float h, out vec3 sR, out float sM, out vec3 ext) {
  float dR = exp(-h / 8.0);
  float dM = exp(-h / 1.2);
  float dO = max(0.0, 1.0 - abs(h - 25.0) / 15.0);
  sR = RAY_S * dR;
  sM = MIE_S * dM;
  ext = sR + MIE_E * dM + OZO_A * dO;
}
float phaseR(float c) { return 3.0 / (16.0 * PI) * (1.0 + c * c); }
float phaseM(float c) {
  const float g = 0.8;
  float k = 3.0 / (8.0 * PI) * (1.0 - g * g) / (2.0 + g * g);
  return k * (1.0 + c * c) / pow(1.0 + g * g - 2.0 * g * c, 1.5);
}`;

/** Needs uTrans. Light left after crossing the air from radius r (km) towards the sun. */
const SUNLIGHT_GLSL = /* glsl */ `
uniform sampler2D uTrans;
vec3 toSun(float r, float mu) {
  float muH = -sqrt(max(0.0, 1.0 - RG * RG / (r * r)));
  // The sun is a disc, so it sets over a few arc minutes and not in one step.
  return texture(uTrans, transUv(r, max(mu, muH))).rgb * smoothstep(-0.005, 0.005, mu - muH);
}`;

const TRANS_FRAG = /* glsl */ `${ATMO_GLSL}
in vec2 vUv; layout(location = 0) out vec4 o;
void main() {
  float H = sqrt(RT * RT - RG * RG);
  float rho = H * vUv.y;
  float r = sqrt(rho * rho + RG * RG);
  float dMin = RT - r, dMax = rho + H;
  float d = dMin + vUv.x * (dMax - dMin);
  float mu = d == 0.0 ? 1.0 : clamp((H * H - rho * rho - d * d) / (2.0 * r * d), -1.0, 1.0);
  vec3 od = vec3(0.0);
  const int N = 64;
  for (int i = 0; i < N; i++) {
    float t = (float(i) + 0.5) / float(N) * d;
    float ri = sqrt(r * r + t * t + 2.0 * r * mu * t);
    vec3 sR; float sM; vec3 e;
    medium(ri - RG, sR, sM, e);
    od += e * d / float(N);
  }
  o = vec4(exp(-od), 1.0);
}`;

const MULTI_FRAG = /* glsl */ `${ATMO_GLSL}${SUNLIGHT_GLSL}
in vec2 vUv; layout(location = 0) out vec4 o;
void main() {
  float muS = vUv.x * 2.0 - 1.0;
  float r = RG + clamp(vUv.y, 0.002, 0.998) * (RT - RG);
  vec3 sun = vec3(sqrt(1.0 - muS * muS), muS, 0.0);
  vec3 L2 = vec3(0.0), fms = vec3(0.0);
  const int D = 8, N = 20;
  for (int a = 0; a < D; a++) for (int b = 0; b < D; b++) {
    float ct = 1.0 - 2.0 * (float(a) + 0.5) / float(D);
    float ph = 2.0 * PI * (float(b) + 0.5) / float(D);
    vec3 dir = vec3(sqrt(1.0 - ct * ct) * cos(ph), ct, sqrt(1.0 - ct * ct) * sin(ph));
    bool g = hitsGround(r, ct);
    float tMax = g ? -r * ct - sqrt(max(0.0, r * r * (ct * ct - 1.0) + RG * RG)) : raySphereExit(r, ct, RT);
    vec3 T = vec3(1.0), l = vec3(0.0), f = vec3(0.0);
    float dt = tMax / float(N);
    for (int i = 0; i < N; i++) {
      vec3 p = vec3(0.0, r, 0.0) + dir * (float(i) + 0.4) * dt;
      float ri = length(p);
      vec3 sR; float sM; vec3 e;
      medium(ri - RG, sR, sM, e);
      vec3 s = sR + sM;
      vec3 step_ = exp(-e * dt);
      vec3 w = T * (1.0 - step_) / max(e, 1e-7);
      l += w * s * toSun(ri, dot(p, sun) / ri) / (4.0 * PI);
      f += w * s;
      T *= step_;
    }
    if (g) {
      vec3 p = vec3(0.0, r, 0.0) + dir * tMax;
      float c = dot(p, sun) / RG;
      l += T * 0.06 / PI * max(0.0, c) * toSun(RG + 0.01, c);
    }
    L2 += l / float(D * D);
    fms += f / float(D * D);
  }
  o = vec4(L2 / (1.0 - fms), 1.0);
}`;

/** Maps a view direction to the sky table. Angles are measured from the geometric horizon. */
export const SKYVIEW_GLSL = /* glsl */ `
uniform float uDip;      // how far the horizon lies below level, radians
uniform vec3 uSun;
vec2 skyUv(vec3 d, float side) {
  float el = asin(clamp(d.y, -1.0, 1.0)) + uDip;
  float v = side > 0.0
    ? 0.5 + 0.5 * sqrt(max(el, 0.0) / (1.5707963 + uDip))
    : 0.5 - 0.5 * sqrt(max(-el, 0.0) / (1.5707963 - uDip));
  v = side > 0.0 ? max(v, 0.5 + 0.5 / 320.0) : min(v, 0.5 - 0.5 / 320.0);
  vec2 a = normalize(d.xz + 1e-6), b = normalize(uSun.xz + 1e-6);
  float az = acos(clamp(dot(a, b), -1.0, 1.0)) / 3.14159265;
  return vec2(sqrt(az), v);
}`;

const VIEW_FRAG = /* glsl */ `${ATMO_GLSL}${SUNLIGHT_GLSL}
// Starlight and airglow, drawn about 60 times brighter than they are, so that they keep their steps in the picture format.
const float NIGHT = 5.8e-5;
uniform sampler2D uMulti;
uniform float uAlt, uDip, uSunMu;
in vec2 vUv;
layout(location = 0) out vec4 oLight;
layout(location = 1) out vec4 oThrough;
void main() {
  float az = vUv.x * vUv.x * PI;
  float s = vUv.y * 2.0 - 1.0;
  bool ground = s < 0.0;
  float el = ground ? -s * s * (0.5 * PI - uDip) - uDip : s * s * (0.5 * PI + uDip) - uDip;
  vec3 dir = vec3(cos(el) * cos(az), sin(el), cos(el) * sin(az));
  vec3 sun = vec3(sqrt(1.0 - uSunMu * uSunMu), uSunMu, 0.0);
  float r = RG + uAlt;
  vec3 pos = vec3(0.0, r, 0.0);
  float t0 = 0.0;
  if (r > RT) {
    float disc = r * r * (dir.y * dir.y - 1.0) + RT * RT;
    if (disc < 0.0 || dir.y > 0.0) { oLight = vec4(0.0); oThrough = vec4(1.0); return; }
    t0 = -r * dir.y - sqrt(disc);
  }
  float t1 = ground ? -r * dir.y - sqrt(max(0.0, r * r * (dir.y * dir.y - 1.0) + RG * RG)) : raySphereExit(r, dir.y, RT);
  float c = dot(dir, sun);
  float pR = phaseR(c), pM = phaseM(c);
  vec3 L = vec3(0.0), T = vec3(1.0);
  const int N = 40;
  float len = t1 - t0;
  float bend = r > RT ? 1.0 : 2.0;    // from inside the air, spend the steps close to the eye
  float prev = 0.0;
  for (int i = 0; i < N; i++) {
    float next = pow(float(i + 1) / float(N), bend) * len;
    float dt = next - prev;
    vec3 p = pos + dir * (t0 + prev + 0.4 * dt);
    prev = next;
    float ri = max(length(p), RG + 0.001);
    float mu = dot(p, sun) / ri;
    vec3 sR; float sM; vec3 e;
    medium(ri - RG, sR, sM, e);
    vec3 step_ = exp(-e * dt);
    vec3 S = toSun(ri, mu) * (sR * pR + sM * pM)
           + texture(uMulti, vec2(mu * 0.5 + 0.5, (ri - RG) / (RT - RG))).rgb * (sR + sM);
    L += T * S * (1.0 - step_) / max(e, 1e-7);
    T *= step_;
  }
  // The night sky is never quite black: starlight, and the faint glow of the air itself, stronger near the horizon.
  if (!ground) L += vec3(0.42, 0.72, 1.25) * NIGHT * (0.55 + 0.75 * exp(-max(el, 0.0) * 5.0)); else L += vec3(0.42, 0.72, 1.25) * NIGHT * 0.5 * smoothstep(-0.12, 0.0, el);
  oLight = vec4(L, 1.0);
  oThrough = vec4(T, 1.0);
}`;

export const dipAngle = (altKm: number): number => Math.acos(EARTH_KM / (EARTH_KM + Math.max(altKm, 0)));

/** The sky as seen from one height. */
export class SkyView {
  readonly rt: THREE.WebGLRenderTarget;
  readonly dip = uni(0);
  private readonly pass: Pass;
  private lastKey = '';

  constructor(trans: THREE.Texture, multi: THREE.Texture, w: number, h: number) {
    this.rt = target(w, h, { count: 2 });
    this.pass = new Pass(VIEW_FRAG, { uTrans: uni(trans), uMulti: uni(multi), uAlt: uni(0), uDip: this.dip, uSunMu: uni(0) });
  }

  update(renderer: THREE.WebGLRenderer, altKm: number, sunY: number): void {
    const alt = Math.max(altKm, 0.002);
    const key = `${alt.toPrecision(4)}|${sunY.toFixed(5)}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    this.dip.value = dipAngle(alt);
    this.pass.u.uAlt.value = alt;
    this.pass.u.uSunMu.value = sunY;
    this.pass.render(renderer, this.rt);
  }
}

export class Atmosphere {
  readonly trans = target(256, 64);
  readonly multi = target(32, 32);
  readonly camera: SkyView;
  readonly sea: SkyView;

  constructor(renderer: THREE.WebGLRenderer) {
    new Pass(TRANS_FRAG, {}).render(renderer, this.trans);
    new Pass(MULTI_FRAG, { uTrans: uni(this.trans.texture) }).render(renderer, this.multi);
    this.camera = new SkyView(this.trans.texture, this.multi.texture, 160, 320);
    this.sea = new SkyView(this.trans.texture, this.multi.texture, 128, 320);
  }

  uniforms(view: SkyView, sun: THREE.IUniform<THREE.Vector3>): Uniforms {
    return {
      uTrans: uni(this.trans.texture), uSkyLight: uni(view.rt.textures[0]), uSkyThrough: uni(view.rt.textures[1]),
      uDip: view.dip, uSun: sun,
    };
  }
}

export { SUNLIGHT_GLSL };
