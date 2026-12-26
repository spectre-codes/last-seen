// The boat: shading, the clear can of diesel, its shadow, and how it rides the waves.
import * as THREE from 'three';
import meta from '../data/boat.json';
import { ATMO_GLSL, SUNLIGHT_GLSL } from './atmosphere.ts';
import { WATER_GLSL } from './buoy.ts';
import { HEMI_GLSL } from './env.ts';
import { withHandle } from './can.ts';
import { DROP, HOOK, lantern, pole } from './lantern.ts';
import { mulberry32 } from '../model/cloud.ts';
import type { Ocean } from './ocean.ts';
import { uni, type Uniforms } from './pass.ts';

type PartName = keyof typeof meta.parts;
const CTOR = { int16: Int16Array, int8: Int8Array, float32: Float32Array, uint8: Uint8Array, uint16: Uint16Array, uint32: Uint32Array };

function part(buf: ArrayBuffer, name: PartName): InstanceType<(typeof CTOR)[keyof typeof CTOR]> {
  const p = meta.parts[name];
  return new CTOR[p.type as keyof typeof CTOR](buf, p.at, p.n);
}

const VERT = /* glsl */ `
in vec4 dat; in vec2 grain;
out vec3 vW; out vec3 vN; out vec2 vG; out vec4 vD; out vec4 vS; out vec3 vL;
uniform mat4 uShadowM;
void main() {
  vec4 w = modelMatrix * vec4(position * ${meta.scale.toFixed(1)}, 1.0);
  vL = position * ${meta.scale.toFixed(1)};
  vW = w.xyz; vN = mat3(modelMatrix) * normal; vG = grain; vD = dat;
  vS = uShadowM * (w + vec4(normalize(vN) * 0.012, 0.0));
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const LIGHTING = /* glsl */ `
${ATMO_GLSL}${SUNLIGHT_GLSL}${HEMI_GLSL}
uniform vec3 uSun, uEye, uLampAt; uniform sampler2D uEnv; uniform float uLamp, uFill;
uniform highp sampler2DShadow uShadow;
const vec3 LAMP = vec3(1.0, 0.56, 0.21);
float sunSeen(vec4 s) {
  vec3 p = s.xyz / s.w * 0.5 + 0.5;
  if (any(lessThan(p.xy, vec2(0.0))) || any(greaterThan(p.xy, vec2(1.0)))) return 1.0;
  float a = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float r = 0.0;
  for (int i = 0; i < 6; i++) {
    float f = (float(i) + 0.5) / 6.0;
    float t = a + f * 14.4;
    r += texture(uShadow, vec3(p.xy + sqrt(f) * vec2(cos(t), sin(t)) * 0.0021, p.z - 0.0009));
  }
  return r / 6.0;
}
vec3 skyFrom(vec3 n, float lod) {
  vec3 u = normalize(vec3(n.x, max(n.y, 0.02), n.z));
  vec3 c = textureLod(uEnv, hemiUv(u), lod).rgb;
  // Below the horizon you see the sea, which is darker.
  return uFill * c * mix(0.16, 1.0, smoothstep(-0.35, 0.12, n.y));
}
float ggx(float nh, float a) { float a2 = a * a; float d = nh * nh * (a2 - 1.0) + 1.0; return a2 / (PI * d * d); }
`;

const FRAG = /* glsl */ `
precision highp float;
${LIGHTING}
uniform sampler2D uWood; uniform float uWet, uPaint, uCoat;
${WATER_GLSL}
in vec3 vW, vN, vL; in vec2 vG; in vec4 vD, vS; uniform mat4 modelMatrix;
layout(location = 0) out vec4 o;
void main() {
  // Your boat's stern lamp on its short pole: the missing boat has a lantern instead.
  if (uPaint > 0.5 && vL.x < -0.54 && vL.x > -0.72 && vL.z < -3.16 && vL.y > 0.78) discard;
  float ao = clamp(vD.x, 0.0, 1.0), edge = vD.y, id = vD.z;
  int mat = int(vD.w * 16.0 * 255.0 / 255.0 + 0.5);
  vec2 g = vG / 0.8 + vec2(id * 7.31, id * 3.17);
  vec3 w = texture(uWood, g).rgb;
  vec3 w2 = texture(uWood, vG / 2.9 + id).rgb;
  float worn = 0.0;
  vec3 paint = vec3(0.0);
  vec3 bare = mix(vec3(0.045, 0.040, 0.035), vec3(0.30, 0.275, 0.24), pow(w.r, 1.35)) * (0.72 + 0.56 * fract(id * 13.7));
  float rough = 0.78, metal = 0.0, height = w.g;
  vec3 base = bare;
  if (mat <= 2 || mat == 7) {
    float w3 = texture(uWood, vG / 0.27 + id * 2.3).b;
    float keep = mat == 0 ? 0.375 : mat == 1 ? 0.385 : mat == 2 ? 0.43 : 0.41;
    paint = mat == 0 ? vec3(0.50, 0.52, 0.50) : mat == 1 ? vec3(0.030, 0.115, 0.150) : mat == 2 ? vec3(0.23, 0.33, 0.35) : vec3(0.095, 0.15, 0.155);
    // The missing boat: the same builder's boat in another paint, red with a white strake, and more worn.
    if (uPaint > 0.5) { paint = mat == 0 ? vec3(0.36, 0.052, 0.026) : mat == 1 ? vec3(0.52, 0.50, 0.44) : mat == 2 ? vec3(0.27, 0.070, 0.034) : vec3(0.115, 0.055, 0.04); keep += 0.016; }
    // Game search coats: 1 = your boat (warm amber with cream-gold strake), 2 = the app's boat (maritime teal with seafoam strake).
    else if (uCoat > 0.5 && uCoat < 1.5) { paint = mat == 0 ? vec3(0.74, 0.41, 0.055) : mat == 1 ? vec3(0.78, 0.64, 0.32) : mat == 2 ? vec3(0.64, 0.39, 0.10) : vec3(0.36, 0.20, 0.05); }
    else if (uCoat >= 1.5) { paint = mat == 0 ? vec3(0.035, 0.46, 0.56) : mat == 1 ? vec3(0.68, 0.78, 0.79) : mat == 2 ? vec3(0.10, 0.50, 0.58) : vec3(0.05, 0.28, 0.34); }
    paint *= 0.80 + 0.35 * w2.b + 0.10 * (fract(id * 5.1) - 0.5);
    float m = w.b * 0.34 + w2.b * 0.22 + w3 * 0.30 + w.r * 0.14 - edge * 0.085 - (1.0 - w.g) * 0.10;
    worn = 1.0 - smoothstep(keep - 0.012, keep + 0.012, m);
    // Flaked edges catch dirt.
    float rim = smoothstep(0.03, 0.0, abs(m - keep)) * 0.30;
    base = mix(paint, bare, worn) * (1.0 - rim);
    rough = mix(0.46 + 0.25 * w2.b, 0.80, worn);
    height = w.g * mix(0.35, 1.0, worn) + (1.0 - worn) * 0.35;
  } else if (mat == 4) { base = vec3(0.34, 0.32, 0.26) * (0.65 + 0.7 * w.r); rough = 0.9; height = w.r * 0.4; }
  else if (mat == 5) { base = mix(vec3(0.16, 0.165, 0.17), vec3(0.055, 0.043, 0.036), smoothstep(0.42, 0.62, w2.b)); rough = mix(0.42, 0.85, smoothstep(0.42, 0.62, w2.b)); metal = 0.6; height = w2.b * 0.4; }
  else if (mat == 6) { base = vec3(0.012); rough = 0.5; height = 0.0; }
  else if (mat == 8) {   // the glass of the lamp: bright in the middle, falling off to its edge
    float face = pow(abs(dot(normalize(vN), normalize(uEye - vW))), 1.5);
    o = vec4(LAMP * (0.02 + uLamp * (0.35 + 1.25 * face)), 1.0); return;
  }

  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  // Bump from the height of the grain and the paint film.
  vec3 px = dFdx(vW), py = dFdy(vW);
  float hx = dFdx(height), hy = dFdy(height);
  vec3 r1 = cross(py, N), r2 = cross(N, px);
  float det = dot(px, r1);
  float amp = 0.0022 / (1.0 + (length(px) + length(py)) * 160.0);
  N = normalize(abs(det) * N - sign(det) * amp * (hx * r1 + hy * r2));

  // Where the water stands on the planks right now, and the dark band that the last waves left above it.
  float side = 0.0, contact = 0.0;
  if (uPaint > 0.5 && ao > 0.2 && vL.y < 0.75 && dot(vN, modelMatrix[0].xyz * sign(vL.x)) > -0.1) {
    float over = vW.y - waterAt(vW.xz, vec4(0.0)), rag = (w2.b - 0.5) * 0.10 + (w.b - 0.5) * 0.05;
    side = smoothstep(0.17 + rag, 0.075 + rag, over); contact = smoothstep(0.022, 0.002, abs(over - 0.006)) * smoothstep(0.42, 0.62, w.b + 0.2 * w2.b);
    // Growth and old stain below the line where it usually floats.
    base = mix(base, vec3(0.040, 0.046, 0.026) * (0.6 + w2.b), 0.75 * smoothstep(0.24, 0.10, vL.y + rag * 1.5));
    base *= mix(1.0, 0.34, side); rough = mix(rough, 0.10, side);
  }

  // Damp boards low in the boat.
  float damp_ = uWet * smoothstep(0.05, -0.14, vL.y) * smoothstep(0.30, 0.62, w2.b + 0.12);
  damp_ = max(damp_, step(vL.y, 0.12) * step(0.0, abs(vL.x) - 0.6) * 0.0);
  base *= mix(1.0, 0.45, damp_); rough = mix(rough, 0.16, damp_);
  base *= mix(0.55, 1.0, smoothstep(0.05, 0.55, ao));

  vec3 V = normalize(uEye - vW);
  float nv = max(dot(N, V), 1e-3);
  vec3 F0 = mix(vec3(0.04), base, metal);
  vec3 dif = base * (1.0 - metal);
  vec3 E = toSun(RG + 0.003, uSun.y) * (uSun.y > -0.03 ? sunSeen(vS) : 0.0);
  // The can stands on this wood: dark right under its edge, and its shadow away from the Sun.
  if (uPaint < 0.5) {
    const vec3 C = vec3(${meta.can.x.toFixed(4)}, ${(meta.can.y + meta.can.h * 0.5).toFixed(4)}, ${meta.can.z.toFixed(4)}), B = vec3(${meta.can.hx.toFixed(4)}, ${(meta.can.h * 0.5).toFixed(4)}, ${meta.can.hz.toFixed(4)});
    vec3 q = vL - C; float off = length(max(abs(q.xz) - B.xz, 0.0)), below = smoothstep(0.10, 0.0, q.y + B.y);
    ao *= 1.0 - below * (0.62 * exp(-off * 30.0) + 0.38 * exp(-off * 7.5));
    vec3 s_ = uSun * mat3(modelMatrix), inv = 1.0 / (s_ + vec3(1e-5)), t0 = (-B - q) * inv, t1 = (B - q) * inv, lo = min(t0, t1), hi = max(t0, t1);
    float in_ = max(max(lo.x, lo.y), lo.z), out_ = min(min(hi.x, hi.y), hi.z);
    // Diesel in clear plastic lets a little light through.
    if (out_ > 0.0) E *= 1.0 - 0.80 * smoothstep(0.0, 0.03 + 0.05 * max(in_, 0.0), out_ - max(in_, 0.0)) * step(-0.02, in_);
  }
  vec3 H = normalize(V + uSun);
  float nl = max(dot(N, uSun), 0.0), nh = max(dot(N, H), 0.0);
  float a = rough * rough;
  float k = a * 0.5;
  float vis = 0.25 / ((nl * (1.0 - k) + k) * (nv * (1.0 - k) + k));
  vec3 F = F0 + (1.0 - F0) * pow(1.0 - max(dot(V, H), 0.0), 5.0);
  vec3 col = E * nl * (dif / PI + F * ggx(nh, a) * vis);
  vec3 amb = skyFrom(N, 5.0) * mix(0.62, 1.0, 0.5 + 0.5 * N.y);
  // One bounce off sunlit boards keeps the inside of the hull from going black.
  float inside = step(vL.y, 1.0) * (1.0 - ao);
  // The same for sky light: what the open side of the hull catches, the hidden boards get second hand.
  col += (dif * 0.8 + 0.025) * skyFrom(vec3(0.0, 1.0, 0.0), 6.0) * vec3(0.34, 0.31, 0.28) * inside * mix(1.0, 0.75, smoothstep(-0.03, 0.05, uSun.y));
  col += dif * (amb * pow(ao, mix(0.85, 1.35, smoothstep(-0.03, 0.05, uSun.y))) + E * 0.085 * inside * (0.5 + 0.5 * dot(N, vec3(uSun.x, 0.0, uSun.z))));
  vec3 Fr = F0 + (max(vec3(1.0 - rough), F0) - F0) * pow(1.0 - nv, 5.0);
  col += Fr * skyFrom(reflect(-V, N), rough * 6.0) * ao * smoothstep(0.0, 0.5, ao);
  // The small stern lamp.
  vec3 l = uLampAt - vW; float d2 = dot(l, l); l /= sqrt(d2 + 1e-3); d2 += 2.2;
  float ln = max(dot(N, l), 0.0);
  float soft_ = uPaint > 0.5 ? 0.20 + 0.80 * ln : 0.25 + 0.75 * ln; if (uPaint > 0.5) d2 -= 1.9;
  col += LAMP * uLamp * (uPaint > 0.5 ? 10.0 : 9.0) * soft_ / d2 * (dif / PI + F0 * ggx(max(dot(N, normalize(l + V)), 0.0), max(a, 0.05)) * 0.3) * smoothstep(0.0, 0.4, ao);
  // The thin line of foam and wet shine right at the water.
  col = mix(col, (skyFrom(vec3(0.0, 1.0, 0.0), 6.0) + LAMP * uLamp * 0.25 / d2) * 0.55, contact * 0.6);
  o = vec4(col, 1.0);
}`;

const CAN_VERT = /* glsl */ `
in float mat; out vec3 vW; out vec3 vN; out float vM; out vec4 vS; out vec3 vL; uniform mat4 uShadowM;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vL = position; vW = w.xyz; vN = mat3(modelMatrix) * normal; vM = mat; vS = uShadowM * w;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

/** An ordinary cheap jerrycan: cloudy yellowed polythene. The diesel is a darker shape seen through the wall. */
const SHELL_FRAG = /* glsl */ `
precision highp float;
${LIGHTING}
uniform vec3 uLevelAt, uLevelUp; uniform sampler2D uWood;
in vec3 vW, vN, vL; in float vM; in vec4 vS;
layout(location = 0) out vec4 o;
void main() {
  vec3 V = normalize(uEye - vW), N = normalize(vN);
  if (dot(N, V) < 0.0) N = -N;
  float nv = max(dot(N, V), 0.0);
  // Scuffs and grime, laid on from the three sides.
  vec3 an = abs(normalize(cross(dFdx(vL), dFdy(vL))));
  vec2 q = an.x > an.y && an.x > an.z ? vL.zy : an.y > an.z ? vL.xz : vL.xy;
  vec3 a = texture(uWood, q * vec2(2.3, 0.55) + 0.17).rgb, b = texture(uWood, q.yx * vec2(5.1, 1.9) + 0.61).rgb;
  float scuff = smoothstep(0.60, 0.78, a.r * 0.55 + b.r * 0.45), grime = smoothstep(0.38, 0.66, a.b * 0.6 + b.b * 0.4);
  vec3 E = toSun(RG + 0.003, uSun.y) * sunSeen(vS);
  vec3 l = uLampAt - vW; float d2 = dot(l, l) + 0.05; vec3 lamp = LAMP * uLamp / d2;
  float ndl = dot(N, uSun);
  if (vM > 0.5) {   // cap
    vec3 base = vec3(0.045, 0.05, 0.05) * (0.7 + 0.5 * a.r);
    o = vec4(base * (E * max(ndl, 0.0) / PI + skyFrom(N, 5.0) + lamp * 0.2) + 0.03 * skyFrom(reflect(-V, N), 4.0), 1.0);
    return;
  }
  float above = dot(vW - uLevelAt, normalize(uLevelUp));
  // The wall is thick and milky, so the diesel's edge is soft.
  float wet = smoothstep(0.007, -0.007, above);
  vec3 wall = mix(vec3(0.60, 0.545, 0.385), vec3(0.47, 0.40, 0.25), grime * 0.7) * (0.92 + 0.16 * scuff);
  vec3 full = mix(vec3(0.33, 0.185, 0.045), vec3(0.205, 0.105, 0.025), smoothstep(0.0, -0.26, above));
  vec3 base = mix(wall, full * (0.75 + 0.5 * scuff), wet * 0.90);
  base *= 1.0 - 0.18 * smoothstep(0.010, 0.0, abs(above + 0.004));      // the line the surface draws on the wall
  // Dirt gathers low down and in the grooves, where the wall turns away.
  base *= mix(0.62, 1.0, smoothstep(${meta.can.y.toFixed(3)}, ${(meta.can.y + 0.10).toFixed(3)}, vL.y)) * mix(0.72, 1.0, smoothstep(0.15, 0.6, nv));
  float wrap = max((ndl + 0.35) / 1.35, 0.0);                           // light soaks round soft plastic
  float through = pow(max(dot(-V, uSun), 0.0), 2.0) * mix(0.30, 0.10, wet);
  vec3 col = base * (E * (wrap / PI + through) + skyFrom(N, 5.0) * 0.95 + lamp * 0.25);
  float f = 0.035 + 0.25 * pow(1.0 - nv, 5.0);
  vec3 H = normalize(V + uSun);
  col += f * mix(0.8, 0.35, scuff) * skyFrom(reflect(-V, N), 3.6) + E * 0.03 * ggx(max(dot(N, H), 0.0), 0.16);
  o = vec4(col, 1.0);
}`;

export interface Pose { heave: number; pitch: number; roll: number }

export class Boat {
  readonly group = new THREE.Group();
  readonly u: Uniforms;
  readonly hullTexture: THREE.DataTexture;
  /** 0 empty, 1 full. */
  fuel = 1;
  /** Chart position (km) and compass heading (radians). */
  x = 0;
  y = 0;
  heading = 0;
  /** Pixels one metre covers at a distance of one metre. */
  readonly px = uni(1000);
  /** The missing boat's lantern swings on its hook. */
  private readonly lamp: THREE.Mesh;
  private readonly pole: THREE.Mesh;
  /** How hard the bow has just hit the water, 0..1. Falls away over a second. */
  readonly slap = uni(0);
  /** How much deeper than usual it lies, metres. */
  private sink = 0;
  /** True while the story is somewhere else: the boat is not drawn. */
  away = false;
  /** How many times its real size it is drawn, where a wide sea is shown small. */
  size = 1;
  private readonly shell: THREE.Mesh;
  private readonly spray: Spray;
  readonly pose: Pose = { heave: 0, pitch: 0, roll: 0 };
  private readonly vel: Pose = { heave: 0, pitch: 0, roll: 0 };
  private readonly slosh = new THREE.Vector3(0, 1, 0);
  private readonly sloshV = new THREE.Vector3();
  private last = NaN;
  private lastBow = 0;
  private readonly shadowRt: THREE.WebGLRenderTarget;
  private readonly shadowCam = new THREE.OrthographicCamera(-4.6, 4.6, 4.6, -4.6, 0.1, 24);
  private readonly shadowScene = new THREE.Scene();
  private readonly shadowGroup = new THREE.Group();

  constructor(buf: ArrayBuffer, wood: THREE.Texture, shared: Uniforms) {
    this.shadowRt = new THREE.WebGLRenderTarget(1536, 1536, { type: THREE.UnsignedByteType, depthTexture: new THREE.DepthTexture(1536, 1536, THREE.UnsignedIntType) });
    const dt = this.shadowRt.depthTexture!;
    dt.compareFunction = THREE.LessEqualCompare;
    dt.minFilter = dt.magFilter = THREE.LinearFilter;
    wood.wrapS = wood.wrapT = THREE.RepeatWrapping;
    wood.anisotropy = 8;
    wood.colorSpace = THREE.NoColorSpace;
    this.u = {
      uTrans: shared.uTrans, uSun: shared.uSun, uEye: shared.uEye, uEnv: shared.uEnv, uLamp: uni(0), uLampAt: uni(new THREE.Vector3()),
      uShadow: uni(dt), uShadowM: uni(new THREE.Matrix4()), uWood: uni(wood), uWet: uni(1), uPaint: uni(0), uCoat: uni(0),
      uLevelAt: uni(new THREE.Vector3()), uLevelUp: uni(new THREE.Vector3(0, 1, 0)), uFill: uni(1),
      ...Object.fromEntries(['uDisp0', 'uDisp1', 'uDisp2', 'uDisp3', 'uPatch', 'uTile0', 'uTile1', 'uTile2', 'uTile3'].map((k) => [k, shared[k]])),
    };
    const mat = (vertexShader: string, fragmentShader: string, o: Partial<THREE.ShaderMaterialParameters> = {}): THREE.ShaderMaterial =>
      new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: this.u, vertexShader, fragmentShader, side: THREE.DoubleSide, ...o });

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(part(buf, 'pos'), 3, true));
    g.setAttribute('normal', new THREE.BufferAttribute(part(buf, 'nor'), 3, true));
    g.setAttribute('grain', new THREE.BufferAttribute(part(buf, 'uv'), 2));
    g.setAttribute('dat', new THREE.BufferAttribute(part(buf, 'dat'), 4, true));
    g.setIndex(new THREE.BufferAttribute(part(buf, 'idx'), 1));
    const body = new THREE.Mesh(g, mat(VERT, FRAG));
    const geo = (n: 'can'): THREE.BufferGeometry => {
      const q = new THREE.BufferGeometry();
      q.setAttribute('position', new THREE.BufferAttribute(part(buf, `${n}Pos`), 3));
      q.setAttribute('normal', new THREE.BufferAttribute(part(buf, `${n}Nor`), 3));
      q.setAttribute('mat', new THREE.BufferAttribute(part(buf, `${n}Mat`), 1));
      q.setIndex(new THREE.BufferAttribute(part(buf, `${n}Idx`), 1));
      return q;
    };
    this.shell = new THREE.Mesh(withHandle(geo('can'), meta.can), mat(CAN_VERT, SHELL_FRAG));
    this.pole = new THREE.Mesh(pole(meta.scale), body.material);
    this.lamp = new THREE.Mesh(lantern(meta.scale), body.material);
    this.lamp.matrixAutoUpdate = false;
    this.pole.visible = this.lamp.visible = false;
    for (const m of [body, this.shell, this.pole, this.lamp]) {
      m.frustumCulled = false;
      this.group.add(m);
    }
    this.group.matrixAutoUpdate = false;
    this.shadowGroup.matrixAutoUpdate = false;
    const depthOnly = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, side: THREE.DoubleSide, colorWrite: false,
      vertexShader: `void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position * ${meta.scale.toFixed(1)}, 1.0); }`,
      fragmentShader: 'precision highp float; layout(location = 0) out vec4 o; void main() { o = vec4(1.0); }',
    });
    const caster = new THREE.Mesh(g, depthOnly);
    caster.frustumCulled = false;
    this.shadowGroup.add(caster);
    this.shadowScene.add(this.shadowGroup);

    this.hullTexture = new THREE.DataTexture(part(buf, 'hull') as Uint8Array<ArrayBuffer>, meta.hull.zn, meta.hull.yn, THREE.RedFormat, THREE.UnsignedByteType);
    this.hullTexture.minFilter = this.hullTexture.magFilter = THREE.LinearFilter;
    this.hullTexture.unpackAlignment = 1;
    this.hullTexture.needsUpdate = true;
    this.spray = new Spray(this.u, this.hullTexture.image.data as Uint8Array);
    this.group.add(this.spray.mesh);
  }

  /** Which of the two boats this is: yours, with the can of diesel, or the missing one. */
  get missing(): boolean { return this.u.uPaint.value > 0.5; }
  set missing(on: boolean) {
    this.u.uPaint.value = on ? 1 : 0;
    this.shell.visible = !on;
    this.pole.visible = this.lamp.visible = on;
    this.u.uFill.value = on || this.u.uCoat.value > 0.5 ? 1.45 : 1; // more of the sky on the side that faces us
    this.sink = on ? 0.19 : 0; // a day of water in the bilge
  }
  /** Optional game hull coat (0 = film default, 1 = amber, 2 = teal). */
  get coat(): number { return this.u.uCoat.value; }
  set coat(v: number) {
    this.u.uCoat.value = v;
    this.u.uFill.value = this.u.uPaint.value > 0.5 || v > 0.5 ? 1.45 : 1;
  }

  /** Floats the boat: heave, pitch and roll chase the water under five points of the hull. */
  float(ocean: Ocean, time: number): void {
    const fx = Math.sin(this.heading);
    const fz = -Math.cos(this.heading);
    const X = this.x * 1000;
    const Z = -this.y * 1000;
    // port = up x forward
    const at = (fwd: number, port: number): number => ocean.heightAt(X + fx * fwd + fz * port, Z + fz * fwd - fx * port, time);
    const k = this.size;
    const [m, b, s, p, q] = [at(0, 0), at(2.5 * k, 0), at(-2.5 * k, 0), at(0, 0.85 * k), at(0, -0.85 * k)];
    const want: Pose = { heave: 0.4 * m + 0.3 * (b + s), pitch: Math.atan((b - s) / (5 * k)) * 0.95, roll: Math.atan((p - q) / (1.7 * k)) * 0.85 };
    const dt = time - this.last;
    this.last = time;
    if (!(dt >= 0 && dt < 0.5)) {
      Object.assign(this.pose, want);
      this.vel.heave = this.vel.pitch = this.vel.roll = 0;
      this.slosh.set(0, 1, 0);
      this.sloshV.set(0, 0, 0);
      return;
    }
    // The bow meets the water: how fast does the surface come up to it?
    const bow = b - (this.pose.heave + 2.5 * Math.sin(this.pose.pitch));
    // On this evening's swell the bow meets the water at 0.15 m/s at most; the hardest tenth of the hits throw water.
    const hit = dt > 0 ? THREE.MathUtils.smoothstep((bow - this.lastBow) / dt, 0.075, 0.135) : 0;
    this.lastBow = bow;
    this.slap.value = Math.min(1, Math.max(this.slap.value * Math.exp(-dt / 0.9), 0.75 * hit));
    this.spray.step(dt, hit, this.vel.heave);
    const spring = { heave: [5.2, 0.75], pitch: [4.2, 0.6], roll: [3.4, 0.38] } as const;
    const n = Math.max(1, Math.ceil(dt / 0.012));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      for (const k of ['heave', 'pitch', 'roll'] as const) {
        const [w, z] = spring[k];
        this.vel[k] += h * (w * w * (want[k] - this.pose[k]) - 2 * z * w * this.vel[k]);
        this.pose[k] += h * this.vel[k];
      }
      // The diesel's surface swings around level, a little late.
      this.sloshV.x += h * (-95 * this.slosh.x - 2.6 * this.sloshV.x - this.vel.roll * 22);
      this.sloshV.z += h * (-60 * this.slosh.z - 2.6 * this.sloshV.z - this.vel.pitch * 16);
      this.slosh.x += h * this.sloshV.x;
      this.slosh.z += h * this.sloshV.z;
    }
  }

  /** `at` is the boat's ground point in the scene. Boat axes: +z bow, +y up, +x port. */
  place(at: THREE.Vector3): THREE.Matrix4 {
    const { heave, pitch, roll } = this.pose;
    const f = new THREE.Vector3(Math.sin(this.heading) * Math.cos(pitch), Math.sin(pitch), -Math.cos(this.heading) * Math.cos(pitch));
    const left = new THREE.Vector3(0, 1, 0).cross(f).normalize().applyAxisAngle(f, -roll);
    const up = f.clone().cross(left);
    const m = this.group.matrix.makeBasis(left, up, f).scale(new THREE.Vector3().setScalar(this.size)).setPosition(at.x, at.y + heave - this.sink * this.size, at.z);
    this.group.matrixWorldNeedsUpdate = true;
    this.spray.mesh.material.uniforms.uPx.value = this.px.value;
    // The lantern hangs plumb, and swings a little late.
    const plumb = new THREE.Vector3(left.y - 1.6 * this.slosh.x, up.y, f.y - 1.6 * this.slosh.z).normalize();
    const swing = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), plumb);
    this.lamp.matrix.compose(HOOK, swing, new THREE.Vector3(1, 1, 1));
    this.u.uLampAt.value.copy(new THREE.Vector3(0, -DROP, 0).applyQuaternion(swing).add(HOOK)).applyMatrix4(m);
    const { can } = meta;
    this.u.uLevelAt.value.set(can.x, can.y + 0.006 + (can.h - 0.055) * Math.max(0, this.fuel), can.z).applyMatrix4(m);
    this.u.uLevelUp.value.set(left.x * this.slosh.x + f.x * this.slosh.z, 1, left.z * this.slosh.x + f.z * this.slosh.z).normalize();
    return m;
  }

  renderShadow(renderer: THREE.WebGLRenderer, sun: THREE.Vector3): void {
    this.shadowGroup.matrix.copy(this.group.matrix);
    this.shadowGroup.matrixWorldNeedsUpdate = true;
    const c = new THREE.Vector3(0, 0.3, 0.3).applyMatrix4(this.group.matrix);
    const s = this.shadowCam;
    s.zoom = 1 / this.size;
    s.far = 24 * this.size;
    s.updateProjectionMatrix();
    s.position.copy(c).addScaledVector(sun, 12 * this.size);
    s.up.set(0, 1, 0);
    s.lookAt(c);
    s.updateMatrixWorld();
    this.u.uShadowM.value.multiplyMatrices(s.projectionMatrix, s.matrixWorldInverse);
    renderer.setRenderTarget(this.shadowRt);
    renderer.clear(true, true, false);
    renderer.render(this.shadowScene, s);
  }
}

/** Drops thrown up where the bow hits a wave. They fly under gravity in the boat's own axes. */
class Spray {
  readonly mesh: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly N = 260;
  private readonly at = new Float32Array(this.N * 4).fill(-9);   // x, y, z, life left 0..1
  private readonly v = new Float32Array(this.N * 4);             // speed, and life lost per second
  private readonly rand = mulberry32(11);
  private next = 0;
  private due = 0;

  /** Half the width of the boat at this height and place along it, to the outside of the wood. */
  private beam(y: number, z: number): number {
    const h = meta.hull;
    const i = Math.round(((z - h.z0) / h.length) * (h.zn - 1));
    const j = Math.round(((y - h.ylo) / (h.yhi - h.ylo)) * (h.yn - 1));
    return i < 0 || i >= h.zn || j >= h.yn ? 0 : (this.hull[Math.max(0, j) * h.zn + i] / 255) * h.max;
  }

  constructor(u: Uniforms, private readonly hull: Uint8Array) {
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.N * 3), 3));
    g.setAttribute('drop', new THREE.BufferAttribute(this.at, 4));
    this.mesh = new THREE.Points(g, new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, uniforms: { ...u, uPx: uni(1000) }, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */ `in vec4 drop; uniform float uPx; out float vA; out vec3 vW;
        void main() {
          vec4 w = modelMatrix * vec4(drop.xyz, 1.0); vW = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
          float r = fract(float(gl_VertexID) * 0.618), size = uPx * mix(0.007, 0.034, r * r * r) * (1.6 - 0.6 * drop.w) / gl_Position.w;
          gl_PointSize = clamp(size, 1.5, 60.0);
          vA = drop.w <= 0.0 ? 0.0 : min(1.0, drop.w * 2.0) * mix(0.75, 0.16, r * r * r) * min(1.0, size / 1.5);
          if (drop.w <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `precision highp float; ${LIGHTING}
        in float vA; in vec3 vW; layout(location = 0) out vec4 o;
        void main() {
          vec2 q = gl_PointCoord * 2.0 - 1.0; float a = vA * exp(-3.0 * dot(q, q));
          float c = max(dot(normalize(vW - uEye), uSun), 0.0);
          vec3 col = skyFrom(vec3(0.0, 1.0, 0.0), 6.0) * 0.8 + toSun(RG + 0.003, uSun.y) * (0.10 + 0.5 * pow(c, 8.0));
          o = vec4(col, 1.0) * a;
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 9;
  }

  step(dt: number, hit: number, lift: number): void {
    const { at, v, rand, N } = this;
    for (let i = 0; i < N; i++) {
      const k = 4 * i;
      if (at[k + 3] <= 0) continue;
      v[k + 1] -= 9.81 * dt;
      for (let j = 0; j < 3; j++) {
        v[k + j] *= Math.exp(-dt * 0.9);
        at[k + j] += v[k + j] * dt;
      }
      at[k + 3] -= v[k + 3] * dt;
      // Gone when it falls back into the sea or touches the wood.
      if (at[k + 1] < -0.12 || Math.abs(at[k]) < this.beam(at[k + 1], at[k + 2])) at[k + 3] = 0;
    }
    this.due = hit > 0.12 ? this.due + (0.3 + 0.7 * hit) * 300 * dt : 0;
    for (; this.due > 1; this.due--) {
      const k = 4 * this.next;
      this.next = (this.next + 1) % N;
      const side = rand() < 0.5 ? -1 : 1;
      const z = 3.25 - 1.5 * rand() ** 1.6;                       // along the bow, most of it right at the stem
      const y = 0.05 + 0.12 * rand();
      at.set([side * (this.beam(y, z) + 0.05), y, z, 1], k);
      // Most drops stay low; a few fly over the gunwale.
      const up = (0.9 + 1.2 * rand() + 2.9 * rand() ** 3) * (0.6 + 0.5 * hit) + lift * 0.3;
      v.set([side * (0.55 + 0.32 * up + 0.7 * rand()), up, 0.1 - 0.9 * rand(), 0.9 + 0.8 * rand()], k);
    }
    this.mesh.geometry.getAttribute('drop').needsUpdate = true;
  }
}

export const BOAT_META = meta;
