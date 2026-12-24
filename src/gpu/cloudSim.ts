// The section 5 drift cloud on the GPU: every particle is one run of the model.
// Each step renders one layer of an array texture, so the whole 24 hours can be replayed or scrubbed.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { LOCKED, interpTime, type PreparedCase, type StencilTag } from '../model/drift.ts';
import { simulateCloudCpu } from '../model/cloud.ts';

const TAGS: StencilTag[] = ['C', 'N', 'S', 'E', 'W'];

const VERT = /* glsl */ `
out vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const FRAG = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler2DArray;
layout(location = 0) out vec4 outPos;
uniform sampler2DArray uPrev;
uniform int uStep;
uniform int uWidth;
uniform uint uSeed;
uniform float uDt;
uniform vec4 uReach;       // distance (km) from the centre to the N, S, E, W stencil points; 0 = no data
uniform vec2 uCur1[5];     // current at C, N, S, E, W at the start of the step, km/h
uniform vec2 uCur2[5];     // the same half a step later
uniform float uAlpha, uSigmaSpeed, uSigmaRad, uSigmaEddy, uSigmaRw;

uvec4 pcg4d(uvec4 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.w; v.y += v.z * v.x; v.z += v.x * v.y; v.w += v.y * v.z;
  v ^= v >> 16u;
  v.x += v.y * v.w; v.y += v.z * v.x; v.z += v.x * v.y; v.w += v.y * v.z;
  return v;
}
vec4 normals(uint id, uint stream) {
  vec4 r = (vec4(pcg4d(uvec4(id, stream, uSeed, 0x9E3779B9u))) + 0.5) / 4294967296.0;
  r.xz = max(r.xz, 1e-9);
  vec2 m = sqrt(-2.0 * log(r.xz));
  vec2 a = 6.283185307 * r.yw;
  return vec4(m.x * cos(a.x), m.x * sin(a.x), m.y * cos(a.y), m.y * sin(a.y));
}
vec2 current(vec2 p, vec2 c[5]) {
  vec2 v = c[0];
  float ew = p.x >= 0.0 ? uReach.z : uReach.w;
  if (ew > 1.0) v += min(1.0, abs(p.x) / ew) * ((p.x >= 0.0 ? c[3] : c[4]) - c[0]);
  float ns = p.y >= 0.0 ? uReach.x : uReach.y;
  if (ns > 1.0) v += min(1.0, abs(p.y) / ns) * ((p.y >= 0.0 ? c[1] : c[2]) - c[0]);
  return v;
}
void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  uint id = uint(t.y * uWidth + t.x);
  vec2 p = uStep == 0 ? vec2(0.0) : texelFetch(uPrev, ivec3(t, uStep), 0).xy;
  vec4 g = normals(id, 0u);
  float m = uAlpha * clamp(1.0 + uSigmaSpeed * g.x, 0.15, 2.5);
  float a = uSigmaRad * g.y;
  mat2 turn = m * mat2(cos(a), sin(a), -sin(a), cos(a));
  vec2 eddy = uSigmaEddy * g.zw;
  vec2 v1 = turn * current(p, uCur1) + eddy;
  vec2 v2 = turn * current(p + 0.5 * uDt * v1, uCur2) + eddy;
  p += uDt * v2 + uSigmaRw * sqrt(uDt) * normals(id, uint(uStep) + 1u).xy;
  outPos = vec4(p, 0.0, 1.0);
}`;

export interface Cloud {
  /** RG32F array texture: layer k holds every particle's position (km east, km north) after step k. */
  texture: THREE.Texture;
  width: number;
  height: number;
  count: number;
  steps: number;
  onGpu: boolean;
  dispose(): void;
}

export function simulateCloud(
  renderer: THREE.WebGLRenderer, p: PreparedCase, width: number, height: number, seed = 1, steps: number = LOCKED.cloudSteps, forceCpu = false,
): Cloud {
  const count = width * height;
  const gl = renderer.getContext() as WebGL2RenderingContext;
  if (forceCpu || !gl.getExtension('EXT_color_buffer_float')) {
    const tex = new THREE.DataArrayTexture(simulateCloudCpu(p, count, seed, steps), width, height, steps + 1);
    tex.format = THREE.RGFormat;
    tex.type = THREE.FloatType;
    tex.needsUpdate = true;
    return { texture: tex, width, height, count, steps, onGpu: false, dispose: () => tex.dispose() };
  }

  const opts: THREE.RenderTargetOptions = {
    format: THREE.RGFormat, type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
    depthBuffer: false, stencilBuffer: false, generateMipmaps: false,
  };
  // Reading a layer while writing another layer of the same texture is a feedback loop in WebGL2,
  // so steps alternate between two targets and the result is gathered into the one that is kept.
  const keep = new THREE.WebGLArrayRenderTarget(width, height, steps + 1, opts);
  const work = new THREE.WebGLArrayRenderTarget(width, height, steps + 1, opts);
  const dt = (p.tEndH - p.tStartH) / steps;
  const reach = (t: StencilTag): number => {
    const n = p.nodes[t];
    return n ? Math.max(Math.abs(n.x), Math.abs(n.y)) : 0;
  };
  const currents = (tH: number): THREE.Vector2[] => TAGS.map((t) => {
    const n = p.nodes[t] ?? p.nodes.C;
    return new THREE.Vector2(interpTime(n.u, tH), interpTime(n.v, tH));
  });
  const sim = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false,
    uniforms: {
      uPrev: { value: null }, uStep: { value: 0 }, uWidth: { value: width }, uSeed: { value: seed >>> 0 }, uDt: { value: dt },
      uReach: { value: new THREE.Vector4(reach('N'), reach('S'), reach('E'), reach('W')) },
      uCur1: { value: currents(0) }, uCur2: { value: currents(0) },
      uAlpha: { value: LOCKED.alphaC }, uSigmaSpeed: { value: LOCKED.sigmaSpeed },
      uSigmaRad: { value: (LOCKED.sigmaDeg * Math.PI) / 180 }, uSigmaEddy: { value: LOCKED.sigmaEddyKmh },
      uSigmaRw: { value: LOCKED.sigmaRwKmSqrtH },
    },
  });
  const copy = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, vertexShader: VERT, depthTest: false, depthWrite: false,
    uniforms: { uSrc: { value: work.texture }, uLayer: { value: 0 } },
    fragmentShader: /* glsl */ `
      precision highp float; precision highp sampler2DArray;
      layout(location = 0) out vec4 o; uniform sampler2DArray uSrc; uniform int uLayer;
      void main() { o = texelFetch(uSrc, ivec3(ivec2(gl_FragCoord.xy), uLayer), 0); }`,
  });
  const quad = new FullScreenQuad(sim);
  const before = renderer.getRenderTarget();
  const autoClear = renderer.autoClear;
  renderer.autoClear = false;
  // Layer 0: everyone starts at the last seen point.
  renderer.setRenderTarget(keep, 0);
  renderer.setClearColor(0x000000, 0);
  renderer.clear(true, false, false);
  for (let k = 0; k < steps; k++) {
    const t = p.tStartH + k * dt;
    const u = sim.uniforms;
    u.uPrev.value = k % 2 === 0 ? keep.texture : work.texture;
    u.uStep.value = k;
    u.uCur1.value = currents(t);
    u.uCur2.value = currents(t + 0.5 * dt);
    renderer.setRenderTarget(k % 2 === 0 ? work : keep, k + 1);
    quad.render(renderer);
  }
  quad.material = copy;
  for (let k = 1; k <= steps; k += 2) {
    copy.uniforms.uLayer.value = k;
    renderer.setRenderTarget(keep, k);
    quad.render(renderer);
  }
  renderer.setRenderTarget(before);
  renderer.autoClear = autoClear;
  work.dispose();
  sim.dispose();
  copy.dispose();
  quad.dispose();
  return { texture: keep.texture, width, height, count, steps, onGpu: true, dispose: () => keep.dispose() };
}

/** Reads one layer back as (x, y) pairs. For tests only: it stalls the GPU. */
export function readCloudLayer(renderer: THREE.WebGLRenderer, cloud: Cloud, layer: number): Float32Array {
  const rt = new THREE.WebGLRenderTarget(cloud.width, cloud.height, { type: THREE.FloatType, depthBuffer: false });
  const quad = new FullScreenQuad(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, vertexShader: VERT, depthTest: false,
    uniforms: { uSrc: { value: cloud.texture }, uLayer: { value: layer } },
    fragmentShader: /* glsl */ `
      precision highp float; precision highp sampler2DArray;
      layout(location = 0) out vec4 o; uniform sampler2DArray uSrc; uniform int uLayer;
      void main() { o = vec4(texelFetch(uSrc, ivec3(ivec2(gl_FragCoord.xy), uLayer), 0).xy, 0.0, 1.0); }`,
  }));
  const before = renderer.getRenderTarget();
  renderer.setRenderTarget(rt);
  quad.render(renderer);
  const px = new Float32Array(cloud.count * 4);
  renderer.readRenderTargetPixels(rt, 0, 0, cloud.width, cloud.height, px);
  renderer.setRenderTarget(before);
  rt.dispose();
  quad.dispose();
  const xy = new Float32Array(cloud.count * 2);
  for (let i = 0; i < cloud.count; i++) {
    xy[2 * i] = px[4 * i];
    xy[2 * i + 1] = px[4 * i + 1];
  }
  return xy;
}
