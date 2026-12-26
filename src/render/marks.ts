// What the model gives to the view from above: the count of the 100,000 runs, the water each boat has looked at, and
// the routes. Input is always chart km east / north of the last seen point.
import * as THREE from 'three';
import type { Cloud } from '../gpu/cloudSim.ts';
import type { CloudStats } from '../model/cloud.ts';
import type { Pt } from '../model/track.ts';
import { SIGHT_KM } from '../model/track.ts';
import { Pass, target, uni, type Uniforms } from './pass.ts';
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

/** The counting grid, cells to a side, and the width of its smoothing in cells: a little under one km after 24 hours. */
export const GRID = 256;
export const BLUR = 2.2;
/** Side of the small picture in which drawn lights are counted: a few runs to each cell. */
const TALLY = 64;
/** Half the width of the grid, km, for runs this far apart. */
const halfWidth = (std: readonly [number, number]): number => Math.max(1.5, 5.2 * Math.max(...std));

/**
 * Counts one hour's runs the way the glow does and returns the count in its fullest cell, after smoothing, as a share
 * of all runs. The glow is drawn against this number, so its brightest place is 1 at every hour.
 */
export function fullest(xy: ArrayLike<number>, stride: number, at: { x: number; y: number; half: number }): number {
  const n = Math.floor(xy.length / stride);
  let a = new Float32Array(GRID * GRID);
  for (let i = 0; i < n; i++) {
    const cx = Math.floor(((xy[i * stride] - at.x) / at.half * 0.5 + 0.5) * GRID);
    const cy = Math.floor(((xy[i * stride + 1] - at.y) / at.half * 0.5 + 0.5) * GRID);
    if (cx >= 0 && cy >= 0 && cx < GRID && cy < GRID) a[cy * GRID + cx]++;
  }
  const k = Array.from({ length: 15 }, (_, i) => Math.exp(-0.5 * ((i - 7) / BLUR) ** 2));
  const sum = k.reduce((x, y) => x + y);
  for (const step of [1, GRID]) {
    const b = new Float32Array(GRID * GRID);
    for (let i = 0; i < b.length; i++) for (let j = -7; j <= 7; j++) b[i] += ((a[i + j * step] ?? 0) * k[j + 7]) / sum;
    a = b;
  }
  let top = 0;
  for (const v of a) if (v > top) top = v;
  return top / n;
}

/**
 * The 100,000 runs as one body of light. They are counted on a grid laid over the sea and the count is lightly
 * smoothed. Its shape and brightness come from the runs and from nothing else.
 */
export class Glow {
  readonly rt = target(GRID, GRID, { format: THREE.RedFormat });
  /** What the grid covers: its middle (km east, north) and half its width (km). */
  readonly at = { x: 0, y: 0, half: 10 };
  private readonly work = target(GRID, GRID, { format: THREE.RedFormat });
  private readonly u: Uniforms;
  private readonly scene = new THREE.Scene();
  private readonly cam = new THREE.Camera();
  private readonly blur: Pass;
  private readonly peaks: number[];
  private key = '';

  /** `stats[h]`: middle and spread of the runs after h hours. `layer(h)`: every run's place then (x, y, ...). */
  constructor(private readonly cloud: Cloud, private readonly stats: readonly CloudStats[], layer: (h: number) => { xy: ArrayLike<number>; stride: number }) {
    this.peaks = stats.map((s, h) => { const { xy, stride } = layer(h); return fullest(xy, stride, { x: s.mean[0], y: s.mean[1], half: halfWidth(s.std) }); });
    this.u = { uPos: uni(cloud.texture), uOrigin: uni(new THREE.Vector2()), uLift: uni(0), uStep: uni(0), uGrid: uni(new THREE.Vector3()), uOne: uni(1) };
    const dots = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Uint8Array(cloud.count * 3), 3)), new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, uniforms: this.u, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
      vertexShader: `${RUNS(cloud)} uniform float uStep; uniform vec3 uGrid; void main() { gl_Position = vec4((pos(gl_VertexID, uStep) - uGrid.xy) / uGrid.z, 0.0, 1.0); gl_PointSize = 1.0; }`,
      fragmentShader: 'precision highp float; uniform float uOne; layout(location = 0) out vec4 o; void main() { o = vec4(uOne, 0.0, 0.0, 1.0); }',
    }));
    dots.frustumCulled = false;
    this.scene.add(dots);
    this.blur = new Pass(/* glsl */ `uniform sampler2D uSrc; uniform vec2 uDir; in vec2 vUv; layout(location = 0) out vec4 o;
      void main() { float s = 0.0, w = 0.0; for (int i = -7; i <= 7; i++) { float k = exp(-0.5 * float(i * i) / ${(BLUR * BLUR).toFixed(3)}); s += k * texture(uSrc, vUv + uDir * float(i) / ${GRID.toFixed(1)}).r; w += k; } o = vec4(s / w, 0.0, 0.0, 1.0); }`, { uSrc: uni(null), uDir: uni(new THREE.Vector2()) });
  }

  spread(step: number): CloudStats {
    const k = Math.min(this.stats.length - 2, Math.max(0, Math.floor(step)));
    const f = Math.min(1, Math.max(0, step - k));
    const mix = (a: readonly number[], b: readonly number[]): [number, number] => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
    return { mean: mix(this.stats[k].mean, this.stats[k + 1].mean), std: mix(this.stats[k].std, this.stats[k + 1].std) };
  }

  /** Counts the runs as they stand after `step` model hours. */
  update(renderer: THREE.WebGLRenderer, step: number): void {
    const key = step.toFixed(3);
    if (key === this.key) return;
    this.key = key;
    const { mean, std } = this.spread(step);
    this.at.x = mean[0];
    this.at.y = mean[1];
    const half = this.at.half = halfWidth(std);
    this.u.uStep.value = step;
    this.u.uGrid.value.set(mean[0], mean[1], half);
    const k = Math.min(this.peaks.length - 2, Math.max(0, Math.floor(step)));
    const f = Math.min(1, Math.max(0, step - k));
    this.u.uOne.value = 1 / (this.cloud.count * (this.peaks[k] + (this.peaks[k + 1] - this.peaks[k]) * f));
    renderer.setRenderTarget(this.rt);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, false, false);
    renderer.render(this.scene, this.cam);
    for (const [from, to, x, y] of [[this.rt, this.work, 1, 0], [this.work, this.rt, 0, 1]] as const) {
      this.blur.u.uSrc.value = from.texture;
      this.blur.u.uDir.value.set(x, y);
      this.blur.render(renderer, to);
    }
  }
}

/**
 * Each of the 100,000 runs is one speck of light, drawn where that run is. Many together make bright water. A run
 * goes out when the boat has passed within its sight of 2 km: it is asked at its own place, on the same map as the dark water.
 * How bright a single speck is, is drawing: a fixed number for each run, and the waves. Where it lies is the model.
 */
export class Specks {
  readonly mesh: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly u: Uniforms;
  /** The same runs through the same tests, but each one adds 1 to a cell of a small picture instead of lighting the sea. */
  private readonly tally = new THREE.Scene();
  private readonly sums = target(TALLY, TALLY);

  /** `above`: the uniforms of the view from above. Clouds, noise, glow and searched water are shared with it. */
  constructor(cloud: Cloud, origin: THREE.IUniform<THREE.Vector2>, res: THREE.IUniform<THREE.Vector2>, above: Uniforms) {
    this.u = {
      uPos: uni(cloud.texture), uOrigin: origin, uLift: uni(0), uStep: uni(cloud.steps), uRes: res, uGain: uni(0), uMany: uni(1),
      uCl: above.uCl, uN2: above.uN2, uTime: above.uTime, uDrift: above.uDrift, uDriftAt: above.uDriftAt, uSearched: above.uSearched, uSearchedAt: above.uSearchedAt, uDawn: above.uDawn,
    };
    const make = (counting: boolean): THREE.ShaderMaterial => new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, uniforms: this.u, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, defines: counting ? { COUNT: 1 } : {},
      vertexShader: /* glsl */ `${RUNS(cloud)}
        uniform float uStep, uTime, uGain, uMany, uDawn; uniform vec2 uRes; uniform vec4 uDriftAt; uniform vec3 uSearchedAt; uniform sampler2D uCl, uN2, uDrift, uSearched;
        out vec3 vC; out float vS;
        void main() {
          vec2 lot = vec2(luck(gl_VertexID), fract(float(gl_VertexID) * 0.7548776662));
          gl_Position = vec4(9.0); gl_PointSize = 1.0; vC = vec3(0.0); vS = 1.0;
          float shown = smoothstep(-0.02, 0.0, uMany - fract(lot.x * 7.0 + lot.y)); if (shown <= 0.0) return;
          vec2 p = pos(gl_VertexID, uStep); vec4 v = viewMatrix * vec4(at(p), 1.0); float z = -v.z / 1000.0; if (z < 0.5) return;
          vec2 su = (p - uSearchedAt.xy) * uSearchedAt.z + 0.5;
          float on = 1.0 - smoothstep(0.35, 0.65, textureLod(uSearched, su, 0.0).g); if (on <= 0.0) return;   // 0.5 is 2 km from the boat's way
          vec4 q = projectionMatrix * v; vec2 s = q.xy / q.w; if (max(abs(s.x), abs(s.y)) > 1.02) return;
          float clear = textureLod(uCl, s * 0.5 + 0.5, 0.0).a;
          #ifdef COUNT   // drawn: in the picture, not in searched water, and not behind a cloud
          if (max(abs(s.x), abs(s.y)) > 1.0 || on < 0.5 || clear < 0.5) { gl_Position = vec4(9.0); return; }
          gl_Position = vec4((vec2(gl_VertexID % ${TALLY}, (gl_VertexID / ${TALLY}) % ${TALLY}) + 0.5) / ${(TALLY / 2).toFixed(1)} - 1.0, 0.0, 1.0); return;
          #endif
          float g = textureLod(uDrift, (p - uDriftAt.xy) * uDriftAt.z + 0.5, 0.0).r * uDriftAt.w;
          float w = textureLod(uN2, p * vec2(0.10, 0.17) + uTime * vec2(0.0009, 0.0016), 0.0).x * 0.5 + textureLod(uN2, p.yx * vec2(0.52, 0.31) - uTime * vec2(0.003, 0.002), 0.0).y * 0.5;
          float tw = 0.5 + 0.5 * sin(uTime * (0.7 + 1.3 * lot.x) + lot.y * 6.2832), rare = pow(lot.y, 6.0);
          float I = (0.34 + 1.7 * rare) * (0.35 + 1.5 * smoothstep(0.36, 0.66, w)) * (0.65 + 0.35 * tw);
          float px = uRes.y / 1080.0, k = 46.0 / z;
          vS = clamp((0.60 + 0.30 * rare) * pow(k, 0.12) * px, 0.55, 1.25);
          gl_Position = vec4(s, 0.0, 1.0); gl_PointSize = ceil(vS * 5.0) + 1.0;
          vec3 col = mix(vec3(0.10, 0.36, 0.95), vec3(0.50, 0.86, 1.0), smoothstep(0.02, 0.80, g));
          vC = col * I * on * shown * uGain * clear * min(k, 1.35) * 0.36 / (vS * vS) * px * px * exp(-z / 420.0);
        }`,
      fragmentShader: /* glsl */ `precision highp float; in vec3 vC; in float vS; layout(location = 0) out vec4 o;
        void main() {
          #ifdef COUNT
          o = vec4(1.0); return;
          #endif
          vec2 q = (gl_PointCoord - 0.5) * (ceil(vS * 5.0) + 1.0) * vec2(0.80, 1.15); o = vec4(vC * exp(-dot(q, q) / (vS * vS)), 1.0); }`,
    });
    const runs = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Uint8Array(cloud.count * 3), 3));
    this.mesh = new THREE.Points(runs, make(false));
    const twin = new THREE.Points(runs, make(true));
    twin.frustumCulled = false;
    this.tally.add(twin);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.visible = false;
  }

  /** How many runs this camera sees as lights right now. The answer comes a few frames later, so that no picture waits for it. */
  async count(renderer: THREE.WebGLRenderer, cam: THREE.Camera): Promise<number> {
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(this.sums);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, false, false);
    renderer.render(this.tally, cam);
    const px = new Uint16Array(TALLY * TALLY * 4);
    const read = renderer.readRenderTargetPixelsAsync(this.sums, 0, 0, TALLY, TALLY, px);
    renderer.setRenderTarget(before);
    await read;
    let n = 0;
    for (let i = 0; i < px.length; i += 4) n += Math.round(THREE.DataUtils.fromHalfFloat(px[i]));
    return n;
  }
}

const CLEAR_MAX = 9;
/** Where the words of the page are, so that no line runs through them. Shared by all lines of one picture. */
export class Clear {
  readonly u: Uniforms = { uWords: uni(Array.from({ length: CLEAR_MAX }, () => new THREE.Vector4())), uPage: uni(new THREE.Vector2(1, 1)), uCount: uni(0) };
  /** For the fragment shader of a line: how much of it shows here. Gone 2 px before a word. Needs uRes. */
  static readonly glsl = /* glsl */ `uniform vec4 uWords[${CLEAR_MAX}]; uniform vec2 uPage; uniform int uCount;
    float clearOf(vec2 res) {
      vec2 at = vec2(gl_FragCoord.x, res.y - gl_FragCoord.y) / res * uPage; float k = 1.0;
      for (int i = 0; i < uCount; i++) { vec2 q = max(uWords[i].xy - at, at - uWords[i].zw); k *= smoothstep(2.0, 7.0, max(q.x, q.y)); }
      return k;
    }`;
  /** Boxes in CSS pixels: left, top, right, bottom. */
  set(boxes: readonly (readonly [number, number, number, number])[]): void {
    this.u.uPage.value.set(innerWidth, innerHeight);
    this.u.uCount.value = Math.min(CLEAR_MAX, boxes.length);
    boxes.slice(0, CLEAR_MAX).forEach((b, i) => this.u.uWords.value[i].set(...b));
  }
}

/** A line on the water with constant width on screen, drawn up to `uTo` km along its length. */
export class Track {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  readonly u: Uniforms;
  length = 0;
  points: Pt[] = [];
  private cap = 0;

  /** `clear`: the places of the words on the page, which this line leaves free. */
  constructor(origin: THREE.IUniform<THREE.Vector2>, res: THREE.IUniform<THREE.Vector2>, color: THREE.Vector3, order = 12, clear: Clear | null = null) {
    this.u = { uOrigin: origin, uLift: uni(1), uRes: res, uWidth: uni(2), uColor: uni(color), uGain: uni(1), uTo: uni(0), uFrom: uni(0), uAlpha: uni(1), uSoft: uni(0), ...clear?.u };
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
        uniform vec3 uColor; uniform float uGain, uAlpha, uSoft; uniform vec2 uRes;
        ${clear ? Clear.glsl : ''}
        in vec2 vP; in float vLen, vW; flat in vec4 vCut; layout(location = 0) out vec4 o;
        void main() {
          if (dot(vP, vCut.xy) < 0.0 || dot(vP - vec2(vLen, 0.0), vCut.zw) > 0.0) discard;
          float d = length(vec2(vP.x - clamp(vP.x, 0.0, vLen), vP.y));
          float a = smoothstep(vW + 0.6, vW - 0.6, d);
          if (uSoft > 0.0) { float e = d / (vW * 4.0); a = max(a * 0.85, 0.30 * exp(-5.0 * e * e) * smoothstep(1.0, 0.7, e)); }
          ${clear ? 'a *= clearOf(uRes);' : ''}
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
    if (n > this.cap || this.cap === 0) { // a route may start as a single point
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

/**
 * The water that has been looked at: 2 km to each side of a boat, as far as it has come. Red: the visitor's search,
 * green: the app's. Neighbouring passes lie 4 km apart, so their strips meet and grow into one patch. Its outer edge
 * is feathered over about 1 km, a quarter of a strip.
 */
export class Strips {
  static readonly SIZE_KM = 220;
  static readonly N = 1024;
  readonly rt = target(Strips.N, Strips.N, { type: THREE.UnsignedByteType });
  /** Middle of the map, km. It reaches 110 km to each side. */
  readonly centre: [number, number] = [0, 0];
  /** How far along its route each boat has looked, km. */
  readonly to: [number, number] = [0, 0];
  private readonly work = target(Strips.N, Strips.N, { type: THREE.UnsignedByteType });
  private readonly scene = new THREE.Scene();
  private readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly meshes: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[];
  private readonly blur: Pass;
  private key = '';

  constructor(private readonly tracks: readonly [Track, Track]) {
    this.meshes = tracks.map((t, i) => {
      const m = new THREE.Mesh(t.mesh.geometry, new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, transparent: true, side: THREE.DoubleSide,
        blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
        uniforms: { uTo: uni(0), uC: uni(new THREE.Vector2()), uMask: uni(i === 0 ? new THREE.Vector2(1, 0) : new THREE.Vector2(0, 1)) },
        vertexShader: /* glsl */ `
          precision highp float; in vec4 seg; in vec2 run; uniform float uTo; uniform vec2 uC; out vec2 vP; flat out vec4 vS;
          void main() {
            float t = clamp((uTo - run.x) / max(run.y - run.x, 1e-6), 0.0, 1.0);
            vec2 a = seg.xy, b = mix(seg.xy, seg.zw, t), d = b - a;
            vec2 dir = length(d) > 1e-6 ? normalize(d) : vec2(1.0, 0.0), n = vec2(-dir.y, dir.x);
            vP = mix(a, b, position.x) + (dir * (position.x * 2.0 - 1.0) + n * position.y) * ${(SIGHT_KM * 1.1).toFixed(3)};
            vS = vec4(a, b);
            gl_Position = uTo <= run.x ? vec4(2.0, 2.0, 2.0, 1.0) : vec4((vP - uC) * ${(2 / Strips.SIZE_KM).toFixed(8)}, 0.0, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          precision highp float; in vec2 vP; flat in vec4 vS; uniform vec2 uMask; layout(location = 0) out vec4 o;
          void main() {
            vec2 d = vS.zw - vS.xy; float t = clamp(dot(vP - vS.xy, d) / max(dot(d, d), 1e-9), 0.0, 1.0);
            if (distance(vP, vS.xy + t * d) > ${SIGHT_KM.toFixed(3)}) discard;
            o = vec4(uMask, 0.0, 1.0);
          }`,
      }));
      m.frustumCulled = false;
      this.scene.add(m);
      return m;
    });
    this.blur = new Pass(/* glsl */ `uniform sampler2D uSrc; uniform vec2 uDir; in vec2 vUv; layout(location = 0) out vec4 o;
      void main() { vec2 s = vec2(0.0); float w = 0.0; for (int i = -5; i <= 5; i++) { float k = exp(-float(i * i) / 8.0); s += k * texture(uSrc, vUv + uDir * float(i)).rg; w += k; } o = vec4(s / w, 0.0, 1.0); }`, { uSrc: uni(null), uDir: uni(new THREE.Vector2()) });
  }

  update(renderer: THREE.WebGLRenderer): void {
    const key = [...this.to, ...this.centre, ...this.tracks.map((t) => t.length)].map((n) => n.toFixed(2)).join();
    if (key === this.key) return;
    this.key = key;
    this.meshes.forEach((m, i) => {
      m.visible = this.to[i] > 0 && this.tracks[i].points.length > 1;
      m.material.uniforms.uTo.value = this.to[i];
      m.material.uniforms.uC.value.set(...this.centre);
    });
    renderer.setRenderTarget(this.rt);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, false, false);
    renderer.render(this.scene, this.cam);
    for (const [from, to, x, y] of [[this.rt, this.work, 1, 0], [this.work, this.rt, 0, 1]] as const) {
      this.blur.u.uSrc.value = from.texture;
      this.blur.u.uDir.value.set(x / Strips.N, y / Strips.N);
      this.blur.render(renderer, to);
    }
  }
}
