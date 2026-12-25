// Clouds: a trade-wind cumulus layer marched in 3D and a thin high ice layer. One representation from
// the sea to space. Where they sit is invented (and the credits say so); how they are lit is not:
// each sample asks the same atmosphere for the sunlight left at its height, so the high layer still
// glows after the sun has set for the boat.
import * as THREE from 'three';
import { ATMO_GLSL, SUNLIGHT_GLSL, type Atmosphere } from './atmosphere.ts';
import { Pass, target, uni, type Uniforms } from './pass.ts';

/** The gap is ragged, following the cover noise, so it never reads as a circle. */
export const GAP_GLSL = /* glsl */ `
float cloudGap(vec2 km) {
  if (uClear.w <= 0.0) return 1.0;
  float ragged = (texture(uCover, km / 37.0 + 0.7).b - 0.5) * 1.1 * uClear.w;
  return smoothstep(uClear.z, uClear.w, distance(km, uClear.xy) + ragged);
}`;

export const CLOUD_GLSL = /* glsl */ `${ATMO_GLSL}${SUNLIGHT_GLSL}
precision highp sampler3D;
uniform sampler2D uCover;
uniform sampler3D uPuff;
uniform vec3 uSun;
uniform vec2 uCloudAt;       // ground position of the camera, km
uniform vec4 uCloudAmount;   // cumulus cover, high cloud, sun strength, sky light strength
uniform sampler2D uSkyLow;   // the sky as seen from the sea
uniform vec4 uClear;         // a gap in the clouds: centre km, inner and outer radius km. Outer 0: no gap
const float CB = 0.62, CT = 2.3;

${GAP_GLSL}
float cumulusCover(vec2 km) {
  vec4 a = texture(uCover, km / 61.0);
  float c = a.r * 0.62 + texture(uCover, km / 17.3 + 0.37).g * 0.38;
  float big = smoothstep(1.0 - uCloudAmount.x, 1.0 - uCloudAmount.x + 0.22, c);
  // Between the big ones, a scatter of small fair-weather puffs.
  float small_ = 0.52 * smoothstep(0.60, 0.74, texture(uCover, km / 13.1 + 0.11).r) * smoothstep(0.34, 0.56, a.b);
  return max(big, small_) * cloudGap(km);
}
float cumulus(vec3 p, bool fine, float far) {   // p.xz km on the ground, p.y height km
  float c = cumulusCover(p.xz);
  if (c <= 0.0) return 0.0;
  float top = CB + 0.25 + (CT - CB - 0.25) * c * c;
  float hf = (p.y - CB) / (top - CB);
  if (hf <= 0.0 || hf >= 1.0) return 0.0;
  float body = c * smoothstep(0.0, 0.08, hf) * (1.0 - smoothstep(0.35, 1.0, hf));
  float n = texture(uPuff, p * vec3(0.52, 0.6, 0.52)).r;
  float d = body - 0.52 * n;
  if (fine && d > 0.0) d -= 0.16 * texture(uPuff, p * 2.3).g * (1.0 - body) * far;
  return smoothstep(0.0, 0.30, d) * 11.0;
}
float highCloud(vec2 km) {
  vec2 q = mat2(0.9, 0.43, -0.43, 0.9) * km;
  float streak = texture(uCover, q / vec2(190.0, 63.0)).b;
  float fibre = texture(uCover, q / vec2(47.0, 9.0) + 0.2).a;
  float gate = texture(uCover, km / 420.0 + 0.61).r;
  return uCloudAmount.y * smoothstep(0.42, 0.9, streak * 0.65 + fibre * 0.35) * smoothstep(0.3, 0.62, gate);
}
// Distance to a shell h km up, from height y along d. -1 if missed. Works from below and from above.
vec2 shell(float y, float dy, float h) {
  float r = RG + y, R = RG + h;
  float disc = r * r * (dy * dy - 1.0) + R * R;
  if (disc < 0.0) return vec2(-1.0);
  float s = sqrt(disc);
  return vec2(-r * dy - s, -r * dy + s);
}
vec3 lit(vec3 col, float od, float c) {
  // Two-lobe phase, with a softer second bounce so thick cloud is not black.
  float g1 = 0.8, g2 = -0.2;
  float p = mix((1.0 - g2 * g2) / pow(1.0 + g2 * g2 - 2.0 * g2 * c, 1.5), (1.0 - g1 * g1) / pow(1.0 + g1 * g1 - 2.0 * g1 * c, 1.5), 0.55) / (4.0 * PI);
  return col * (p * exp(-od) + 0.055 * exp(-od * 0.22));
}
// Light and see-through of all cloud between the eye and tMax (km).
vec4 cloudsFrom(vec3 eye, vec3 d, float tMax, float jitter, int steps, int lightSteps) {
  // Sky light on the cloud: overhead, towards the sun, and away from it.
  vec3 skyTint = PI * 0.24 * (texture(uSkyLow, vec2(0.7, 0.9)).rgb * 2.0 + texture(uSkyLow, vec2(0.25, 0.62)).rgb + texture(uSkyLow, vec2(0.95, 0.62)).rgb);
  vec3 L = vec3(0.0); float T = 1.0;
  float c = dot(d, uSun);
  // The high layer is a sheet 9 km up.
  vec4 hi = vec4(0.0, 0.0, 0.0, 1.0);
  vec2 s9 = shell(eye.y, d.y, 9.0);
  float t9 = eye.y < 9.0 ? s9.y : s9.x;
  if (t9 > 0.0 && t9 < tMax && uCloudAmount.y > 0.0) {
    vec3 p = eye + d * t9;
    float slant = max(0.06, abs((p.y + RG) / (RG + 9.0) * d.y));
    // A real layer has depth. Without the second factor, a camera passing through this sheet sees nothing else for one frame.
    float fade = exp(-t9 / 900.0) * smoothstep(0.0, 8.9, t9);
    float od = highCloud(uCloudAt + p.xz) * fade / slant * 0.12;
    vec3 up = normalize(p + vec3(0.0, RG, 0.0));
    float a = 1.0 - exp(-od);
    hi = vec4(a * (uCloudAmount.z * toSun(RG + 9.0, dot(up, uSun)) * (0.10 + 0.55 * pow(max(c, 0.0), 6.0)) + uCloudAmount.w * skyTint), 1.0 - a);
  }
  vec2 a = shell(eye.y, d.y, CB), b = shell(eye.y, d.y, CT);
  float t0, t1;
  if (eye.y < CB) { t0 = a.y; t1 = b.y; }
  else if (eye.y > CT) { t0 = b.x; t1 = a.x > 0.0 ? a.x : b.y; }
  else { t0 = 0.0; t1 = d.y < 0.0 && a.x > 0.0 ? a.x : b.y; }
  t1 = min(t1, tMax);
  if (b.y > 0.0 && t0 >= 0.0 && t1 > t0 && t0 < 220.0 + eye.y * 9.0) {
    t1 = min(t1, t0 + 60.0);
    // Steps grow with distance: fine where a cloud fills the screen, coarse at the horizon.
    float grow = 2.4 / float(steps);
    float cap = (t1 - t0) / (0.55 * float(steps));
    float dist = t0;
    float seen = 0.0;
    float t = t0, dt = 0.0;
    // Long strides through clear air. On touching a cloud: step back, then go through it finely.
    bool inside = false; int clear_ = 0;
    for (int i = 0; i < steps; i++) {
      float stride = min(max(0.10, (t - (eye.y > CT ? t0 : 0.0)) * grow), max(cap, 0.10));
      if (i == 0) t += jitter * stride;
      else t += inside ? dt : stride;
      if (t > t1) break;
      vec3 q = eye + d * t;
      float h = length(vec3(q.x, q.y + RG, q.z)) - RG;
      vec3 p = vec3(uCloudAt.x + q.x, h, uCloudAt.y + q.z);
      if (!inside) {
        if (cumulus(p, false, 0.0) <= 0.0) continue;
        dt = stride * 0.30;
        t = max(t0, t - stride + jitter * dt);
        inside = true; clear_ = 0;
        continue;
      }
      float den = cumulus(p, true, exp(-t / 14.0));
      if (den <= 0.0) { if (++clear_ > 4) inside = false; continue; }
      clear_ = 0;
      float od = 0.0;
      float ls = 0.10;
      vec3 lp = p;
      for (int j = 0; j < lightSteps; j++) {
        lp += uSun * ls;
        od += cumulus(lp, false, 0.0) * ls;
        ls *= 1.9;
      }
      float mu = dot(normalize(vec3(q.x, q.y + RG, q.z)), uSun);
      vec3 sunL = uCloudAmount.z * toSun(RG + h, mu);
      float hf = clamp((h - CB) / 1.2, 0.0, 1.0);
      vec3 S = lit(sunL, od, c) * 2.2 + uCloudAmount.w * skyTint * (0.35 + 0.65 * hf);
      float aStep = 1.0 - exp(-den * dt);
      float w = T * aStep;
      L += w * S;
      dist = mix(dist, t, w / max(seen + w, 1e-4));
      seen += w;
      T *= 1.0 - aStep;
      if (T < 0.02) break;
    }
    // Distant cloud sinks into the haze, whose colour is already in the sky behind it.
    float fade = exp(-dist / 85.0);
    if (eye.y > 12.0) fade = 1.0;
    L *= fade; T = mix(1.0, T, fade);
  }
  return eye.y < 9.0 ? vec4(L + T * hi.rgb, T * hi.a) : vec4(hi.rgb + hi.a * L, T * hi.a);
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

const NOISE3D = /* glsl */ `
uniform float uZ; in vec2 vUv; layout(location = 0) out vec4 o;
uvec3 h3(uvec3 v) { v = v * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; return v; }
float worley(vec3 p, int per) {
  ivec3 i = ivec3(floor(p)); vec3 f = fract(p); float m = 1.0;
  for (int z = -1; z < 2; z++) for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) {
    ivec3 c = ivec3(x, y, z);
    vec3 q = vec3(h3(uvec3((i + c + per) % per))) / 4294967296.0;
    vec3 d = vec3(c) + q - f; m = min(m, dot(d, d));
  }
  return sqrt(m);
}
void main() {
  vec3 p = vec3(vUv, uZ);
  float a = worley(p * 4.0, 4) * 0.68 + worley(p * 9.0, 9) * 0.32;
  float b = worley(p * 6.0, 6) * 0.65 + worley(p * 12.0, 12) * 0.35;
  o = vec4(clamp(a * 1.25, 0.0, 1.0), clamp(b * 1.2, 0.0, 1.0), 0.0, 1.0);
}`;

export class Clouds {
  readonly uniforms: Uniforms;
  private readonly cover = target(512, 512, { type: THREE.UnsignedByteType, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  private readonly puff: THREE.WebGL3DRenderTarget;
  private readonly march: Pass;
  private readonly resolve: Pass;
  private history: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private raw: THREE.WebGLRenderTarget;
  private frame = 0;
  private fresh = true;
  private readonly prevVP = new THREE.Matrix4();

  constructor(renderer: THREE.WebGLRenderer, atmo: Atmosphere, sun: THREE.IUniform<THREE.Vector3>) {
    new Pass(NOISE2D, {}).render(renderer, this.cover);
    const S = 64;
    this.puff = new THREE.WebGL3DRenderTarget(S, S, S, { type: THREE.UnsignedByteType, depthBuffer: false });
    Object.assign(this.puff.texture, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, wrapR: THREE.RepeatWrapping, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    const p3 = new Pass(NOISE3D, { uZ: uni(0) });
    for (let z = 0; z < S; z++) {
      p3.u.uZ.value = (z + 0.5) / S;
      renderer.setRenderTarget(this.puff, z);
      renderer.render(p3Scene(p3), P3_CAM);
    }
    this.uniforms = {
      uTrans: uni(atmo.trans.texture), uCover: uni(this.cover.texture), uPuff: uni(this.puff.texture), uSun: sun,
      uCloudAt: uni(new THREE.Vector2()), uCloudAmount: uni(new THREE.Vector4(0.5, 1, 1, 1)), uClear: uni(new THREE.Vector4()), uSkyLow: uni(atmo.sea.rt.textures[0]),
    };
    this.march = new Pass(/* glsl */ `${CLOUD_GLSL}
      uniform mat4 uRay; uniform vec3 uEye; uniform float uFrame; uniform ivec2 uSteps;
      in vec2 vUv; layout(location = 0) out vec4 o;
      void main() {
        vec4 f = uRay * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
        vec3 d = normalize(f.xyz);   // not divided by f.w: that is 1/far, which rounds to 0 at some heights and blanks the frame
        float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * uFrame, vec2(0.06711056, 0.00583715))));
        vec2 g = shell(uEye.y, d.y, 0.0);
        o = cloudsFrom(uEye, d, g.x > 0.0 ? g.x : 1e6, j, uSteps.x, uSteps.y);
      }`, { ...this.uniforms, uRay: uni(new THREE.Matrix4()), uEye: uni(new THREE.Vector3()), uFrame: uni(0), uSteps: uni(new THREE.Vector2(26, 5)) });
    this.resolve = new Pass(/* glsl */ `
      uniform sampler2D uRaw, uOld; uniform mat4 uRay, uPrev; uniform vec3 uEye; uniform float uKeep; uniform vec2 uMove;
      in vec2 vUv; layout(location = 0) out vec4 o;
      void main() {
        vec2 px = 1.0 / vec2(textureSize(uRaw, 0));
        vec4 c = texture(uRaw, vUv), sum = c, sq = c * c;
        for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) {
          if (x == 0 && y == 0) continue;
          vec4 s = texture(uRaw, vUv + px * vec2(x, y));
          sum += s; sq += s * s;
        }
        vec4 mean = sum / 9.0, dev = sqrt(max(sq / 9.0 - mean * mean, 0.0)) * 1.8 + vec4(mean.rgb * 0.01, 1e-4);
        vec4 f = uRay * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
        vec3 d = normalize(f.xyz);   // not divided by f.w: that is 1/far, which rounds to 0 at some heights and blanks the frame
        // Where was this bit of cloud last frame? Use the height of the cumulus layer.
        float t = abs(uEye.y - 1.2) / max(abs(d.y), 0.02);
        vec4 q = uPrev * vec4(d * min(t, 400.0) * 1000.0 + vec3(uMove.x, 0.0, uMove.y) + vec3(0.0, uEye.y * 1000.0, 0.0), 1.0);
        vec2 uv = q.xy / q.w * 0.5 + 0.5;
        bool ok = q.w > 0.0 && all(greaterThan(uv, vec2(0.0))) && all(lessThan(uv, vec2(1.0)));
        vec4 h = clamp(texture(uOld, uv), mean - dev, mean + dev);
        o = mix(mix(c, mean, 0.6), h, ok ? uKeep : 0.0);
      }`, { uRaw: uni(null), uOld: uni(null), uRay: uni(new THREE.Matrix4()), uPrev: uni(new THREE.Matrix4()), uEye: uni(new THREE.Vector3()), uKeep: uni(0.9), uMove: uni(new THREE.Vector2()) });
    this.raw = target(4, 4);
    this.history = [target(4, 4), target(4, 4)];
  }

  resize(w: number, h: number): void {
    for (const t of [this.raw, ...this.history]) t.setSize(w, h);
    this.fresh = true;
  }

  get texture(): THREE.Texture { return this.history[this.frame & 1].texture; }

  /** `eye` is above the ground point the scene is centred on, km. `ray` turns clip space into view directions. */
  render(renderer: THREE.WebGLRenderer, eyeKm: number, ray: THREE.Matrix4, viewProj: THREE.Matrix4, moveM: THREE.Vector2, steps: [number, number]): void {
    this.frame++;
    const m = this.march.u;
    m.uRay.value.copy(ray);
    m.uEye.value.set(0, eyeKm, 0);
    m.uFrame.value = this.frame % 64;
    m.uSteps.value.set(...steps);
    this.march.render(renderer, this.raw);
    const r = this.resolve.u;
    r.uRaw.value = this.raw.texture;
    r.uOld.value = this.history[(this.frame + 1) & 1].texture;
    r.uRay.value.copy(ray);
    r.uPrev.value.copy(this.prevVP);
    r.uEye.value.set(0, eyeKm, 0);
    r.uMove.value.copy(moveM);
    r.uKeep.value = this.fresh ? 0 : 0.92;
    this.fresh = false;
    this.resolve.render(renderer, this.history[this.frame & 1]);
    this.prevVP.copy(viewProj);
  }
}

const P3_CAM = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
let p3: THREE.Mesh | null = null;
function p3Scene(p: Pass): THREE.Mesh {
  p3 ??= new THREE.Mesh(new THREE.PlaneGeometry(2, 2), p.material);
  p3.frustumCulled = false;
  return p3;
}
