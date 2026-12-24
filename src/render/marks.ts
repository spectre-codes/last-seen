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

/** 100,000 runs of the drift model. `hour` picks the moment; each point leaves a short trace of where it was. */
export class Particles {
  readonly group = new THREE.Group();
  readonly u: Uniforms;

  constructor(cloud: Cloud, origin: THREE.IUniform<THREE.Vector2>) {
    this.u = {
      uPos: uni(cloud.texture), uStep: uni(0), uTail: uni(1.5), uOrigin: origin, uLift: uni(1), uSize: uni(2), uGain: uni(1),
      uTint: uni(new THREE.Vector3(0.62, 0.84, 1.0)), uTrace: uni(0.35),
    };
    const fetch = /* glsl */ `
      precision highp float; precision highp int; precision highp sampler2DArray;
      uniform sampler2DArray uPos; uniform float uStep, uTail;
      ${PLACE}
      vec2 pos(int id, float s) {
        ivec2 t = ivec2(id % ${cloud.width}, id / ${cloud.width});
        s = clamp(s, 0.0, ${cloud.steps.toFixed(1)});
        int k = min(int(s), ${cloud.steps - 1});
        return mix(texelFetch(uPos, ivec3(t, k), 0).xy, texelFetch(uPos, ivec3(t, k + 1), 0).xy, s - float(k));
      }`;
    const common = { glslVersion: THREE.GLSL3, uniforms: this.u, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending };
    const dots = new THREE.BufferGeometry();
    dots.setAttribute('position', new THREE.BufferAttribute(new Uint8Array(cloud.count * 3), 3));
    const pts = new THREE.Points(dots, new THREE.ShaderMaterial({
      ...common,
      vertexShader: /* glsl */ `${fetch}
        uniform float uSize; out float vK;
        void main() {
          gl_Position = projectionMatrix * viewMatrix * vec4(at(pos(gl_VertexID, uStep)), 1.0);
          float r = fract(float(gl_VertexID) * 0.61803398875);
          vK = 0.45 + 1.1 * r * r;
          gl_PointSize = uSize * (0.8 + 0.4 * r);
        }`,
      fragmentShader: /* glsl */ `precision highp float; uniform vec3 uTint; uniform float uGain; in float vK; layout(location = 0) out vec4 o;
        void main() { vec2 q = gl_PointCoord * 2.0 - 1.0; o = vec4(uTint * uGain * vK * exp(-2.6 * dot(q, q)), 1.0); }`,
    }));
    const lines = new THREE.BufferGeometry();
    lines.setAttribute('position', new THREE.BufferAttribute(new Uint8Array(cloud.count * 2 * 3), 3));
    const traces = new THREE.LineSegments(lines, new THREE.ShaderMaterial({
      ...common,
      vertexShader: /* glsl */ `${fetch}
        out float vA;
        void main() {
          float e = float(gl_VertexID & 1);
          vA = 1.0 - e;
          gl_Position = projectionMatrix * viewMatrix * vec4(at(pos(gl_VertexID >> 1, uStep - e * uTail)), 1.0);
        }`,
      fragmentShader: /* glsl */ `precision highp float; uniform vec3 uTint; uniform float uGain, uTrace; in float vA; layout(location = 0) out vec4 o;
        void main() { o = vec4(uTint * uGain * uTrace * vA * vA, 1.0); }`,
    }));
    for (const m of [pts, traces]) {
      m.frustumCulled = false;
      m.renderOrder = 10;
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
    this.u = { uOrigin: origin, uLift: uni(1), uRes: res, uWidth: uni(2), uColor: uni(color), uGain: uni(1), uTo: uni(0), uFrom: uni(0), uDash: uni(0), uAlpha: uni(1) };
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 2, 1, 3]);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, uniforms: this.u, transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */ `
        precision highp float;
        in vec4 seg; in vec2 run; uniform float uWidth, uTo, uFrom; uniform vec2 uRes;
        out vec2 vP; out float vLen; out float vRun; out float vW;
        ${PLACE}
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
          float w = uWidth * 0.5 + 1.0;
          vec4 c = mix(ca, cb, position.x);
          vec2 off = nrm * position.y * w + dir * (position.x * 2.0 - 1.0) * w;
          gl_Position = t1 <= t0 || (a.z > zn && b.z > zn) ? vec4(2.0, 2.0, 2.0, 1.0) : c + vec4(off / uRes * 2.0 * c.w, 0.0, 0.0);
          vP = vec2(position.x * l + (position.x * 2.0 - 1.0) * w, position.y * w);
          vLen = l; vW = uWidth * 0.5; vRun = mix(run.x + t0 * len, run.x + t1 * len, position.x);
        }`,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform vec3 uColor; uniform float uGain, uDash, uAlpha; in vec2 vP; in float vLen, vRun, vW; layout(location = 0) out vec4 o;
        void main() {
          float d = length(vec2(vP.x - clamp(vP.x, 0.0, vLen), vP.y));
          float a = smoothstep(vW + 0.6, vW - 0.6, d);
          if (uDash > 0.0) a *= smoothstep(0.30, 0.24, abs(fract(vRun / uDash) - 0.5));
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
    if (n > this.cap || !g.getAttribute('seg')) {
      this.cap = Math.max(64, n * 2);
      g.setAttribute('seg', new THREE.InstancedBufferAttribute(new Float32Array(this.cap * 4), 4));
      g.setAttribute('run', new THREE.InstancedBufferAttribute(new Float32Array(this.cap * 2), 2));
    }
    const seg = g.getAttribute('seg') as THREE.BufferAttribute;
    const run = g.getAttribute('run') as THREE.BufferAttribute;
    let s = 0;
    for (let i = 0; i < n; i++) {
      const L = Math.hypot(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]);
      seg.setXYZW(i, ...points[i], ...points[i + 1]);
      run.setXY(i, s, s + L);
      s += L;
    }
    seg.needsUpdate = run.needsUpdate = true;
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
