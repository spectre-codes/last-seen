// Everything drawn on the water that comes from the model or from NOAA: the 100,000 particles,
// the tracks, and the searched strips. Input is always chart km east / north of the last seen point.
import * as THREE from 'three';
import type { Cloud } from '../gpu/cloudSim.ts';
import type { Pt } from '../model/track.ts';
import { SIGHT_KM } from '../model/track.ts';
import { REACH } from './limits.ts';
import { target, uni, type Uniforms } from './pass.ts';
import { SPHERE_GLSL } from './sea.ts';

const PLACE = /* glsl */ `${SPHERE_GLSL}
uniform vec2 uOrigin; uniform float uLift;
vec3 at(vec2 km) { return onEarth(vec2(km.x - uOrigin.x, uOrigin.y - km.y) * 1000.0, uLift); }`;

/** Reads the stored runs. Between two computed hours a run follows a smooth curve through the computed points. */
const RUNS = (c: Cloud): string => /* glsl */ `
  precision highp float; precision highp int; precision highp sampler2DArray;
  uniform sampler2DArray uPos;
  ${PLACE}
  vec2 hourly(int id, int k) { return texelFetch(uPos, ivec3(id % ${c.width}, id / ${c.width}, clamp(k, 0, ${c.steps})), 0).xy; }
  vec2 pos(int id, float s) {
    s = clamp(s, 0.0, ${c.steps.toFixed(1)});
    int k = min(int(s), ${c.steps - 1}); float f = s - float(k);
    vec2 a = hourly(id, k), b = hourly(id, k + 1);
    vec2 m0 = k == 0 ? b - a : 0.5 * (b - hourly(id, k - 1)), m1 = k == ${c.steps - 1} ? b - a : 0.5 * (hourly(id, k + 2) - a);
    float f2 = f * f, f3 = f2 * f;
    return (2.0 * f3 - 3.0 * f2 + 1.0) * a + (f3 - 2.0 * f2 + f) * m0 + (3.0 * f2 - 2.0 * f3) * b + (f3 - f2) * m1;
  }
  float luck(int id) { return fract(float(id) * 0.61803398875 + 0.5); }`;

const TRAIL_STEPS = 4;

/**
 * 100,000 runs of the drift model, lying on the water. They are first counted into a map of how many pass
 * through each pixel; that count then sets the brightness along a curve with a ceiling, so a crowd gets
 * smoother and never whiter. Each run drags its own last hours behind it.
 */
export class Particles {
  /** The finished layer, drawn over the sea with the other marks. */
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  readonly u: Uniforms;
  readonly look: Uniforms;
  private readonly rt = target(4, 4, { format: THREE.RedFormat });
  private readonly scene = new THREE.Scene();

  constructor(cloud: Cloud, origin: THREE.IUniform<THREE.Vector2>, clouds: THREE.IUniform) {
    this.u = {
      uPos: uni(cloud.texture), uOrigin: origin, uLift: uni(1),
      /** Hour shown, length of the trail in hours, share of the runs that have appeared, dot size in pixels. */
      uStep: uni(0), uTail: uni(2), uShow: uni(1), uSize: uni(2), uDot: uni(1), uTrail: uni(0.1),
    };
    this.look = { uDense: uni(this.rt.texture), uCloud: clouds, uGain: uni(1), uDim: uni(1) };
    const common = { glslVersion: THREE.GLSL3, uniforms: this.u, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending };
    const count = (n: number): THREE.BufferGeometry => new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Uint8Array(n * 3), 3));
    const shown = 'uniform float uStep, uShow; float shown(int id) { return smoothstep(0.0, 0.12, uShow * 1.12 - luck(id)); }';
    const dots = new THREE.Points(count(cloud.count), new THREE.ShaderMaterial({
      ...common,
      vertexShader: /* glsl */ `${RUNS(cloud)}
        uniform float uSize; ${shown} out float vK;
        void main() {
          float r = luck(gl_VertexID * 7 + 3);
          vK = shown(gl_VertexID) * (0.4 + 1.2 * r * r);
          gl_Position = vK <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(at(pos(gl_VertexID, uStep)), 1.0);
          gl_PointSize = uSize * (0.8 + 0.4 * r);
        }`,
      fragmentShader: /* glsl */ `precision highp float; uniform float uDot; in float vK; layout(location = 0) out vec4 o;
        void main() { vec2 q = gl_PointCoord * 2.0 - 1.0; o = vec4(uDot * vK * exp(-2.4 * dot(q, q)), 0.0, 0.0, 1.0); }`,
    }));
    const trails = new THREE.LineSegments(count(cloud.count * TRAIL_STEPS * 2), new THREE.ShaderMaterial({
      ...common,
      vertexShader: /* glsl */ `${RUNS(cloud)}
        uniform float uTail; ${shown} out float vA;
        void main() {
          int id = gl_VertexID / ${TRAIL_STEPS * 2}, j = (gl_VertexID % ${TRAIL_STEPS * 2} + 1) / 2;
          float back = float(j) / ${TRAIL_STEPS.toFixed(1)}, r = luck(id * 7 + 3);
          // All runs have a trail: short and faint for most, longer for a few, so the eye can follow single paths.
          float far = r * r * r * r;
          vA = shown(id) * (1.0 - back) * (1.0 - back) * (0.25 + 1.5 * far * far);
          gl_Position = shown(id) <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(at(pos(id, max(0.0, uStep - back * uTail * (0.22 + 0.78 * far)))), 1.0);
        }`,
      fragmentShader: 'precision highp float; uniform float uTrail; in float vA; layout(location = 0) out vec4 o; void main() { o = vec4(uTrail * vA, 0.0, 0.0, 1.0); }',
    }));
    for (const m of [trails, dots]) {
      m.frustumCulled = false;
      this.scene.add(m);
    }
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, uniforms: this.look, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
      vertexShader: 'out vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `
        precision highp float; uniform sampler2D uDense, uCloud; uniform float uGain, uDim; in vec2 vUv; layout(location = 0) out vec4 o;
        void main() {
          vec2 t = 0.75 / vec2(textureSize(uDense, 0));
          float d = 0.25 * (texture(uDense, vUv + t).r + texture(uDense, vUv - t).r + texture(uDense, vUv + vec2(t.x, -t.y)).r + texture(uDense, vUv + vec2(-t.x, t.y)).r);
          float v = 1.0 - exp(-d);
          // Cloud above the water hides what lies under it.
          float clear_ = smoothstep(0.15, 0.95, texture(uCloud, vUv).a);
          o = vec4(mix(vec3(0.20, 0.54, 0.50), vec3(0.34, 0.66, 0.58), v) * v * uGain * uDim * clear_, 1.0);
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
    this.mesh.visible = false;
  }

  /** Counts the runs into the map. Call once the camera stands where it will be drawn from. */
  update(renderer: THREE.WebGLRenderer, camera: THREE.Camera, w: number, h: number): void {
    if (!this.mesh.visible) return;
    this.rt.setSize(w, h);
    renderer.setRenderTarget(this.rt);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, false, false);
    renderer.render(this.scene, camera);
  }
}

/** A handful of the same runs, each with its whole path from the last seen point as a thin line. */
export class FewRuns {
  readonly group = new THREE.Group();
  readonly u: Uniforms;

  constructor(cloud: Cloud, readonly count: number, origin: THREE.IUniform<THREE.Vector2>, res: THREE.IUniform<THREE.Vector2>, color: THREE.Vector3) {
    this.u = { uPos: uni(cloud.texture), uOrigin: origin, uLift: uni(1), uRes: res, uStep: uni(0), uJoin: uni(1), uWidth: uni(1.4), uGain: uni(1), uTrace: uni(0.5), uColor: uni(color), uSize: uni(9), uFade: uni(9) };
    // Those that join late set off from the last seen point and catch up.
    const mine = `${RUNS(cloud)} uniform float uStep, uJoin; float hourOf(int id) { float x = clamp((uJoin * 1.7 - luck(id)) / 0.7, 0.0, 1.0); return uStep * x * x * (3.0 - 2.0 * x); }`;
    const common = { glslVersion: THREE.GLSL3, uniforms: this.u, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide };
    const M = 96;
    const strip = new THREE.InstancedBufferGeometry();
    strip.setAttribute('position', new THREE.BufferAttribute(Float32Array.from({ length: (M + 1) * 6 }, (_, i) => [((i / 6) | 0) / M, i % 6 < 3 ? -1 : 1, 0][i % 3]), 3));
    strip.setIndex(Array.from({ length: M }, (_, i) => [2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 2, 2 * i + 1, 2 * i + 3]).flat());
    strip.instanceCount = count;
    const lines = new THREE.Mesh(strip, new THREE.ShaderMaterial({
      ...common,
      vertexShader: /* glsl */ `${mine}
        uniform vec2 uRes; uniform float uWidth, uFade; out float vY, vA;
        void main() {
          float h = hourOf(gl_InstanceID), s = h * position.x;
          mat4 vp = projectionMatrix * viewMatrix;
          vec4 a = vp * vec4(at(pos(gl_InstanceID, s)), 1.0), b = vp * vec4(at(pos(gl_InstanceID, min(s + 0.05, 24.0))), 1.0), c = vp * vec4(at(pos(gl_InstanceID, max(s - 0.05, 0.0))), 1.0);
          vec2 d = (b.xy / b.w - c.xy / c.w) * uRes; float l = length(d);
          vec2 n = l > 1e-5 ? vec2(-d.y, d.x) / l : vec2(0.0);
          float w = uWidth * 0.5 + 1.0;
          vY = position.y * w; vA = h <= 0.0 ? 0.0 : 0.25 + 0.75 * exp(-(h - s) / uFade);
          gl_Position = a + vec4(n * vY / uRes * 2.0 * a.w, 0.0, 0.0);
        }`,
      fragmentShader: /* glsl */ `precision highp float; uniform vec3 uColor; uniform float uGain, uTrace, uWidth; in float vY, vA; layout(location = 0) out vec4 o;
        void main() { o = vec4(uColor * uGain * uTrace * vA * smoothstep(uWidth * 0.5 + 0.8, uWidth * 0.5 - 0.6, abs(vY)), 1.0); }`,
    }));
    const heads = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Uint8Array(count * 3), 3)), new THREE.ShaderMaterial({
      ...common,
      vertexShader: /* glsl */ `${mine} uniform float uSize; out float vOn;
        void main() { float h = hourOf(gl_VertexID); vOn = smoothstep(0.0, 0.4, h); gl_Position = projectionMatrix * viewMatrix * vec4(at(pos(gl_VertexID, h)), 1.0); gl_PointSize = uSize; }`,
      fragmentShader: /* glsl */ `precision highp float; uniform vec3 uColor; uniform float uGain; in float vOn; layout(location = 0) out vec4 o;
        void main() { vec2 q = gl_PointCoord * 2.0 - 1.0; float d = dot(q, q); o = vec4(uColor * uGain * vOn * (smoothstep(0.16, 0.05, d) + 0.25 * exp(-5.0 * d) * (1.0 - d)), 1.0); }`,
    }));
    for (const m of [lines, heads]) {
      m.frustumCulled = false;
      m.renderOrder = 11;
      this.group.add(m);
    }
    this.group.visible = false;
  }
}

/** A line on the water with constant width on screen, drawn up to `uTo` km along its length. */
export class Track {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  readonly u: Uniforms;
  length = 0;
  points: Pt[] = [];
  private cap = 0;

  constructor(origin: THREE.IUniform<THREE.Vector2>, res: THREE.IUniform<THREE.Vector2>, color: THREE.Vector3, order = 12) {
    this.u = { uOrigin: origin, uLift: uni(1), uRes: res, uWidth: uni(2), uColor: uni(color), uGain: uni(1), uTo: uni(0), uFrom: uni(0), uAlpha: uni(1), uSoft: uni(0) };
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 2, 1, 3]);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, uniforms: this.u, transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */ `
        precision highp float;
        in vec4 seg, near; in vec2 run; uniform float uWidth, uTo, uFrom, uSoft; uniform vec2 uRes;
        out vec2 vP; out float vLen, vW; flat out vec4 vCut;
        ${PLACE}
        // Direction of the neighbouring piece on screen, seen from the shared joint. Zero: no neighbour.
        vec2 beside(vec2 km, vec2 joint, float zn) {
          vec4 v = viewMatrix * vec4(at(km), 1.0);
          if (v.z > zn) return vec2(0.0);
          vec4 c = projectionMatrix * v; vec2 d = c.xy / c.w * uRes * 0.5 - joint;
          return dot(d, d) > 1e-6 ? normalize(d) : vec2(0.0);
        }
        void main() {
          float len = max(run.y - run.x, 1e-6);
          float t0 = clamp((uFrom - run.x) / len, 0.0, 1.0), t1 = clamp((uTo - run.x) / len, 0.0, 1.0);
          vec4 a = viewMatrix * vec4(at(mix(seg.xy, seg.zw, t0)), 1.0), b = viewMatrix * vec4(at(mix(seg.xy, seg.zw, t1)), 1.0);
          // Cut off whatever is behind the camera.
          float zn = -projectionMatrix[3][2] / (projectionMatrix[2][2] - 1.0) * 1.02;
          if (a.z > zn && b.z < zn) a = mix(a, b, (a.z - zn) / (a.z - b.z));
          else if (b.z > zn && a.z < zn) b = mix(b, a, (b.z - zn) / (b.z - a.z));
          vec4 ca = projectionMatrix * a, cb = projectionMatrix * b;
          vec2 pa = ca.xy / ca.w * uRes * 0.5, pb = cb.xy / cb.w * uRes * 0.5;
          vec2 d = pb - pa; float l = length(d);
          vec2 dir = l > 1e-3 ? d / l : vec2(1.0, 0.0), nrm = vec2(-dir.y, dir.x);
          float w = uWidth * 0.5 * (1.0 + 3.0 * uSoft) + 1.0;
          vec4 c = mix(ca, cb, position.x);
          // Two pieces share a joint along the line that halves their angle, so nothing is painted twice.
          vec2 p0 = t0 > 0.0 || near.xy == seg.xy ? vec2(0.0) : beside(near.xy, pa, zn), p1 = t1 < 1.0 || uTo <= run.y || near.zw == seg.zw ? vec2(0.0) : beside(near.zw, pb, zn);
          vec2 c0 = p0 == vec2(0.0) ? p0 : dir - p0, c1 = p1 == vec2(0.0) ? p1 : dir + p1;
          vCut = vec4(dot(c0, dir), dot(c0, nrm), dot(c1, dir), dot(c1, nrm));
          vec2 off = nrm * position.y * w + dir * (position.x * 2.0 - 1.0) * w;
          gl_Position = t1 <= t0 || (a.z > zn && b.z > zn) ? vec4(2.0, 2.0, 2.0, 1.0) : c + vec4(off / uRes * 2.0 * c.w, 0.0, 0.0);
          vP = vec2(position.x * l + (position.x * 2.0 - 1.0) * w, position.y * w);
          vLen = l; vW = uWidth * 0.5;
        }`,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform vec3 uColor; uniform float uGain, uAlpha, uSoft; in vec2 vP; in float vLen, vW; flat in vec4 vCut; layout(location = 0) out vec4 o;
        void main() {
          if (dot(vP, vCut.xy) < 0.0 || dot(vP - vec2(vLen, 0.0), vCut.zw) > 0.0) discard;
          float d = length(vec2(vP.x - clamp(vP.x, 0.0, vLen), vP.y));
          float a = smoothstep(vW + 0.6, vW - 0.6, d);
          if (uSoft > 0.0) { float e = d / (vW * 4.0); a = max(a * 0.85, 0.30 * exp(-5.0 * e * e) * smoothstep(1.0, 0.7, e)); }
          if (a < 0.004) discard;
          a *= uAlpha;
          o = vec4(uColor * uGain * a, a);
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    this.mesh.visible = false;
  }

  set(points: readonly Pt[]): void {
    this.points = points.map((p) => [...p]);
    const n = points.length - 1;
    const g = this.mesh.geometry;
    if (n > this.cap) {
      this.cap = Math.max(1024, n * 2);
      // three.js remembers the first buffer's size and never draws more pieces than that, unless told to forget.
      g.dispose();
      g.setAttribute('seg', new THREE.InstancedBufferAttribute(new Float32Array(this.cap * 4), 4));
      g.setAttribute('near', new THREE.InstancedBufferAttribute(new Float32Array(this.cap * 4), 4));
      g.setAttribute('run', new THREE.InstancedBufferAttribute(new Float32Array(this.cap * 2), 2));
    }
    const seg = g.getAttribute('seg') as THREE.BufferAttribute;
    const near = g.getAttribute('near') as THREE.BufferAttribute;
    const run = g.getAttribute('run') as THREE.BufferAttribute;
    const loop = n > 2 && points[0][0] === points[n][0] && points[0][1] === points[n][1];
    let s = 0;
    for (let i = 0; i < n; i++) {
      const L = Math.hypot(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]);
      seg.setXYZW(i, ...points[i], ...points[i + 1]);
      near.setXYZW(i, ...(i > 0 ? points[i - 1] : loop ? points[n - 1] : points[0]), ...(i < n - 1 ? points[i + 2] : loop ? points[1] : points[n]));
      run.setXY(i, s, s + L);
      s += L;
    }
    seg.needsUpdate = near.needsUpdate = run.needsUpdate = true;
    g.instanceCount = Math.max(0, n);
    this.length = s;
  }

  /** Point and compass heading (radians) at a distance along the track. */
  at(km: number): { x: number; y: number; heading: number } {
    let s = 0;
    const p = this.points;
    for (let i = 0; i < p.length - 1; i++) {
      const dx = p[i + 1][0] - p[i][0];
      const dy = p[i + 1][1] - p[i][1];
      const L = Math.hypot(dx, dy);
      if (s + L >= km || i === p.length - 2) {
        const t = L > 0 ? Math.min(1, Math.max(0, (km - s) / L)) : 0;
        return { x: p[i][0] + t * dx, y: p[i][1] + t * dy, heading: Math.atan2(dx, dy) };
      }
      s += L;
    }
    return { x: p[0]?.[0] ?? 0, y: p[0]?.[1] ?? 0, heading: 0 };
  }
}

/** A map of the searched water: 1 on the track, SIGHT_EDGE exactly 2 km away. */
export class Strips {
  static readonly SIZE_KM = 220;
  readonly rt = target(1536, 1536, { type: THREE.UnsignedByteType });
  readonly centre: Pt = [20, 12];
  private readonly scene = new THREE.Scene();
  private readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly meshes: THREE.Mesh[] = [];
  private key = '';

  constructor(private readonly tracks: readonly [Track, Track]) {
    tracks.forEach((t, i) => {
      const m = new THREE.Mesh(t.mesh.geometry, new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, transparent: true, side: THREE.DoubleSide,
        blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
        uniforms: { uTo: t.u.uTo, uC: uni(new THREE.Vector2(...this.centre)), uMask: uni(i === 0 ? new THREE.Vector2(1, 0) : new THREE.Vector2(0, 1)) },
        vertexShader: /* glsl */ `
          precision highp float; in vec4 seg; in vec2 run; uniform float uTo; uniform vec2 uC; out vec2 vP; flat out vec4 vS;
          void main() {
            float t = clamp((uTo - run.x) / max(run.y - run.x, 1e-6), 0.0, 1.0);
            vec2 a = seg.xy, b = mix(seg.xy, seg.zw, t), d = b - a;
            vec2 dir = length(d) > 1e-6 ? normalize(d) : vec2(1.0, 0.0), n = vec2(-dir.y, dir.x);
            vP = mix(a, b, position.x) + (dir * (position.x * 2.0 - 1.0) + n * position.y) * ${(SIGHT_KM * REACH).toFixed(3)};
            vS = vec4(a, b);
            gl_Position = uTo <= run.x ? vec4(2.0, 2.0, 2.0, 1.0) : vec4((vP - uC) * ${(2 / Strips.SIZE_KM).toFixed(8)}, 0.0, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          precision highp float; in vec2 vP; flat in vec4 vS; uniform vec2 uMask; layout(location = 0) out vec4 o;
          void main() {
            vec2 d = vS.zw - vS.xy; float t = clamp(dot(vP - vS.xy, d) / max(dot(d, d), 1e-9), 0.0, 1.0);
            o = vec4(uMask * max(0.0, 1.0 - distance(vP, vS.xy + t * d) / ${(SIGHT_KM * REACH).toFixed(3)}), 0.0, 1.0);
          }`,
      }));
      m.frustumCulled = false;
      this.meshes.push(m);
      this.scene.add(m);
    });
  }

  update(renderer: THREE.WebGLRenderer): void {
    const key = this.tracks.map((t) => `${t.mesh.visible ? t.u.uTo.value.toFixed(2) : 0}:${t.length.toFixed(2)}`).join('|');
    if (key === this.key) return;
    this.key = key;
    this.meshes.forEach((m, i) => { m.visible = this.tracks[i].mesh.visible && this.tracks[i].points.length > 1; });
    renderer.setRenderTarget(this.rt);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, false, false);
    renderer.render(this.scene, this.cam);
  }
}

/** A light on the water, constant size on screen: the boat from afar, the last seen point, the buoy. */
export class Beacon {
  readonly mesh: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly u: Uniforms;

  constructor(origin: THREE.IUniform<THREE.Vector2>, color: THREE.Vector3) {
    this.u = { uOrigin: origin, uLift: uni(1), uAt: uni(new THREE.Vector2()), uColor: uni(color), uGain: uni(1), uSize: uni(40), uRing: uni(0), uCore: uni(1) };
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
    this.mesh = new THREE.Points(g, new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, uniforms: this.u, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `precision highp float; uniform vec2 uAt; uniform float uSize; ${PLACE}
        void main() { gl_Position = projectionMatrix * viewMatrix * vec4(at(uAt), 1.0); gl_PointSize = uSize; }`,
      fragmentShader: /* glsl */ `
        precision highp float; uniform vec3 uColor; uniform float uGain, uRing, uCore, uSize; layout(location = 0) out vec4 o;
        void main() {
          float d = length(gl_PointCoord * 2.0 - 1.0);
          float px = 2.0 / uSize;
          float core = smoothstep(px * 4.0, px * 2.0, d) + 0.35 * exp(-d * d * 34.0) * (1.0 - smoothstep(0.7, 1.0, d));
          float ring = uRing > 0.0 && uRing < 1.0 ? smoothstep(px * 2.2, px * 0.6, abs(d - uRing)) * (1.0 - uRing) : 0.0;
          o = vec4(uColor * uGain * (core * uCore + ring), 1.0);
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 14;
    this.mesh.visible = false;
  }
}
