// FFT ocean. Four square patches of different size hold different wavelengths, so the sea does not
// visibly repeat. The spectrum is scaled so that 4 x the standard deviation of the surface equals the
// real significant wave height, split between wind sea and swell the way the wave model gives it.
import * as THREE from 'three';
import { gaussian, mulberry32 } from '../model/cloud.ts';
import { Pass, target, uni } from './pass.ts';

export interface SeaState {
  wave_height: number; wave_direction: number; wave_period: number;
  wind_wave_height: number; wind_wave_direction: number; wind_wave_period: number;
  swell_wave_height: number; swell_wave_direction: number; swell_wave_period: number;
  wind_speed_ms: number; wind_direction: number;
}

export const G = 9.81;
export const N = 256;
export const PATCH_M = [1583, 283, 47.3, 7.1] as const;
const CASCADES = PATCH_M.length;
export const CHOP = 1.25;
/**
 * Whitecaps start where the surface folds this many spreads more than usual, for each patch. This is a look, not a
 * measurement: the wind that evening (3.3 m/s) would raise far fewer. The page says so.
 */
const BREAK = [9, 2.0, 1.85, 9] as const;

interface Train { hs: number; tp: number; toX: number; toZ: number; spread: number; gamma: number }

/**
 * Splits the wave model's sea state into wave trains. It names the total height, the wind sea and the first swell, but not what
 * makes up the rest. Here a quarter of that energy goes to a short cross sea and the remainder to a second swell,
 * so the total height stays exactly as the model gives it.
 */
export function waveTrains(s: SeaState): Train[] {
  const rest = Math.sqrt(Math.max(0, s.wave_height ** 2 - s.wind_wave_height ** 2 - s.swell_wave_height ** 2));
  // Directions are where waves come FROM. Scene axes: x east, z south.
  const to = (deg: number): { toX: number; toZ: number } => ({ toX: -Math.sin((deg * Math.PI) / 180), toZ: Math.cos((deg * Math.PI) / 180) });
  return [
    { hs: s.wind_wave_height, tp: s.wind_wave_period, ...to(s.wind_wave_direction), spread: 4, gamma: 3.3 },
    { hs: s.swell_wave_height, tp: s.swell_wave_period, ...to(s.swell_wave_direction), spread: 18, gamma: 5 },
    { hs: rest * Math.sqrt(0.75), tp: s.wave_period, ...to(s.wave_direction), spread: 12, gamma: 4 },
    { hs: rest * Math.sqrt(0.25), tp: s.wave_period * 0.5, ...to((s.wave_direction + s.wind_wave_direction) / 2), spread: 6, gamma: 2.5 },
  ].filter((t) => t.hs > 0.01 && t.tp > 0.3);
}

/** JONSWAP energy per unit k-area, unscaled. */
function jonswap(kx: number, kz: number, t: Train): number {
  const k = Math.hypot(kx, kz);
  const w = Math.sqrt(G * k);
  const wp = (2 * Math.PI) / t.tp;
  if (w < 0.45 * wp) return 0;
  const sig = w <= wp ? 0.07 : 0.09;
  const s = w ** -5 * Math.exp(-1.25 * (wp / w) ** 4) * t.gamma ** Math.exp(-((w - wp) ** 2) / (2 * sig * sig * wp * wp));
  const c = (kx * t.toX + kz * t.toZ) / k;
  // Directions spread out away from the peak.
  const sp = Math.max(1, t.spread * (w > wp ? (wp / w) ** 2 : (w / wp) ** 4));
  const dir = Math.max(0, 0.5 + 0.5 * c) ** sp;
  const norm = Math.sqrt(sp + 1); // keeps the energy per frequency roughly constant as the spread widens
  return s * dir * norm * 0.5 * Math.sqrt(G / k) / k;
}

export interface Wave { kx: number; kz: number; w: number; re: number; im: number }

export interface Spectrum { h0: Float32Array; big: Wave[]; hs: number; slopeVar: number; /** Share of the slope variance in each patch. */ slopes: number[] }

/** Starting amplitudes for all four patches, packed into a 2 x 2 atlas, plus the biggest waves for the boat. */
export function buildSpectrum(s: SeaState, seed = 5): Spectrum {
  const trains = waveTrains(s);
  const g = gaussian(mulberry32(seed));
  const re = PATCH_M.map(() => new Float64Array(N * N));
  const im = PATCH_M.map(() => new Float64Array(N * N));
  const energy = trains.map((t) => PATCH_M.map((_, c) => forEachK(c, (_i, kx, kz, dk2) => jonswap(kx, kz, t) * dk2)));
  const total = trains.map((_, i) => energy[i].reduce((a, e) => a + e.reduce((x, y) => x + y, 0), 0));
  const waves: Wave[] = [];
  for (let c = 0; c < CASCADES; c++) {
    forEachK(c, (i, kx, kz) => {
      const r1 = g();
      const r2 = g();
      let variance = 0;
      trains.forEach((t, j) => { variance += (energy[j][c][i] / total[j]) * (t.hs / 4) ** 2; });
      // h = 2 Re sum h0 exp(i(kx - wt)), so each wave carries a variance of 2 |h0|^2.
      const a = Math.sqrt(variance / 4);
      re[c][i] = a * r1;
      im[c][i] = a * r2;
      if (c < 2 && variance > 0) waves.push({ kx, kz, w: Math.sqrt(G * Math.hypot(kx, kz)), re: a * r1, im: a * r2 });
      return 0;
    });
  }
  // One random draw can land a few percent off, so rescale it to the real height exactly.
  let v = 0;
  for (let c = 0; c < CASCADES; c++) for (let i = 0; i < N * N; i++) v += 2 * (re[c][i] ** 2 + im[c][i] ** 2);
  const target4 = Math.sqrt(trains.reduce((a, t) => a + t.hs * t.hs, 0));
  const f = target4 / (4 * Math.sqrt(v));
  const h0 = new Float32Array(4 * (2 * N) * (2 * N));
  for (let c = 0; c < CASCADES; c++) {
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const j = ((N - y) % N) * N + ((N - x) % N);
      const o = 4 * ((y + (c >> 1) * N) * 2 * N + x + (c & 1) * N);
      h0[o] = f * re[c][i];
      h0[o + 1] = f * im[c][i];
      h0[o + 2] = f * re[c][j];
      h0[o + 3] = -f * im[c][j];
    }
  }
  const big = waves.map((w) => ({ ...w, re: w.re * f, im: w.im * f }))
    .sort((a, b) => b.re ** 2 + b.im ** 2 - a.re ** 2 - a.im ** 2).slice(0, 1400);
  // How rough the whole sea looks when single waves are too small to see.
  let slopeVar = 0;
  const slopes = PATCH_M.map((_, c) => { let v = 0; forEachK(c, (i, kx, kz) => { v += 2 * f * f * (re[c][i] ** 2 + im[c][i] ** 2) * (kx * kx + kz * kz); return 0; }); return v; });
  slopeVar = slopes.reduce((a, b) => a + b, 0);
  return { h0, big, hs: target4, slopeVar, slopes };

  /** Visits every wavenumber that patch c is responsible for. */
  function forEachK(c: number, f2: (i: number, kx: number, kz: number, dk2: number) => number): Float64Array {
    const out = new Float64Array(N * N);
    const dk = (2 * Math.PI) / PATCH_M[c];
    const lo = c === 0 ? 0 : (2 * Math.PI / PATCH_M[c]) * 6;
    const hi = c === CASCADES - 1 ? dk * N * 0.36 : (2 * Math.PI / PATCH_M[c + 1]) * 6;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const kx = (x < N / 2 ? x : x - N) * dk;
      const kz = (y < N / 2 ? y : y - N) * dk;
      const k = Math.hypot(kx, kz);
      if (k > 0 && k >= lo && k < hi && Math.max(Math.abs(kx), Math.abs(kz)) < dk * N * 0.48) out[y * N + x] = f2(y * N + x, kx, kz, dk * dk);
    }
    return out;
  }
}

const EVOLVE = /* glsl */ `
uniform sampler2D uH0; uniform float uTime; uniform vec4 uPatch;
layout(location = 0) out vec4 a;
vec2 cmul(vec2 p, vec2 q) { return vec2(p.x * q.x - p.y * q.y, p.x * q.y + p.y * q.x); }
vec2 ci(vec2 p) { return vec2(-p.y, p.x); }
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  ivec2 cell = px / ${N}; ivec2 n = px - cell * ${N};
  float L = uPatch[cell.y * 2 + cell.x];
  vec2 k = 6.283185307 / L * vec2(n - ${N} * ivec2(greaterThanEqual(n, ivec2(${N / 2}))));
  float kl = max(length(k), 1e-6);
  float ph = sqrt(${G} * kl) * uTime;
  vec4 h0 = texelFetch(uH0, px, 0);
  vec2 e = vec2(cos(ph), -sin(ph));
  vec2 h = cmul(h0.xy, e) + cmul(h0.zw, vec2(e.x, -e.y));
  vec2 ih = ci(h) / kl;
  // Three real fields in two complex ones: sideways push x + i z, and height.
  a = vec4(ih * k.x + ci(ih * k.y), h);
}`;

const FFT = /* glsl */ `
uniform sampler2D uA; uniform float uSub; uniform bool uVertical;
layout(location = 0) out vec4 a;
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  ivec2 base = (px / ${N}) * ${N}; ivec2 n = px - base;
  float i = float(uVertical ? n.y : n.x);
  int e = int(floor(i / uSub) * (uSub * 0.5) + mod(i, uSub * 0.5));
  ivec2 pe = base + (uVertical ? ivec2(n.x, e) : ivec2(e, n.y));
  ivec2 po = pe + (uVertical ? ivec2(0, ${N / 2}) : ivec2(${N / 2}, 0));
  float ang = 6.283185307 * i / uSub;
  vec2 w = vec2(cos(ang), sin(ang));
  vec4 v = texelFetch(uA, po, 0);
  a = texelFetch(uA, pe, 0) + vec4(v.x * w.x - v.y * w.y, v.x * w.y + v.y * w.x, v.z * w.x - v.w * w.y, v.z * w.y + v.w * w.x);
}`;

// Slopes and folding come from neighbouring points of the finished surface.
const UNPACK = /* glsl */ `
uniform sampler2D uA, uFoam; uniform ivec2 uCell; uniform float uFade, uTwoCells, uFold;
layout(location = 0) out vec4 disp; layout(location = 1) out vec4 slope;
vec3 at(ivec2 n) { return texelFetch(uA, ((n + ${N}) & ${N - 1}) + uCell * ${N}, 0).xyz; }
void main() {
  ivec2 n = ivec2(gl_FragCoord.xy);
  vec3 c = at(n);
  vec3 dx = (at(n + ivec2(1, 0)) - at(n - ivec2(1, 0))) / uTwoCells;
  vec3 dz = (at(n + ivec2(0, 1)) - at(n - ivec2(0, 1))) / uTwoCells;
  float jx = 1.0 + ${CHOP.toFixed(2)} * dx.x, jz = 1.0 + ${CHOP.toFixed(2)} * dz.y;
  float jac = jx * jz - ${(CHOP * CHOP).toFixed(2)} * dx.y * dz.x;
  // A crest that folds breaks at once; what it leaves behind thins out over the next seconds.
  float foam = max(smoothstep(1.0, 1.35, (1.0 - jac) / uFold), texelFetch(uFoam, n, 0).a * uFade);
  disp = vec4(${CHOP.toFixed(2)} * c.x, c.z, ${CHOP.toFixed(2)} * c.y, foam);
  vec2 s = vec2(dx.z, dz.z) / max(vec2(jx, jz), 0.25);
  slope = vec4(s, s * s);
}`;

export class Ocean {
  readonly spectrum: Spectrum;
  readonly disp: THREE.Texture[] = [];
  readonly slope: THREE.Texture[] = [];
  readonly patch = new THREE.Vector4(...PATCH_M);
  private readonly maps: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget][];
  private readonly ping: THREE.WebGLRenderTarget;
  private readonly pong: THREE.WebGLRenderTarget;
  private readonly evolve: Pass;
  private readonly fft: Pass;
  private readonly unpack: Pass;
  private flip = 0;
  private lastTime = 0;

  constructor(renderer: THREE.WebGLRenderer, sea: SeaState) {
    this.spectrum = buildSpectrum(sea);
    const h0 = new THREE.DataTexture(this.spectrum.h0, 2 * N, 2 * N, THREE.RGBAFormat, THREE.FloatType);
    h0.needsUpdate = true;
    const o: THREE.RenderTargetOptions = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter };
    this.ping = target(2 * N, 2 * N, o);
    this.pong = target(2 * N, 2 * N, o);
    const map = (): THREE.WebGLRenderTarget => target(N, N, {
      count: 2, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping,
      anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()),
    });
    this.maps = PATCH_M.map(() => [map(), map()]);
    this.evolve = new Pass(EVOLVE, { uH0: uni(h0), uTime: uni(0), uPatch: uni(this.patch) });
    this.fft = new Pass(FFT, { uA: uni(null), uSub: uni(2), uVertical: uni(false) });
    this.unpack = new Pass(UNPACK, { uA: uni(null), uCell: uni(new THREE.Vector2()), uFoam: uni(null), uFade: uni(1), uTwoCells: uni(1), uFold: uni(1) });
    this.maps.forEach(([m], c) => { [this.disp[c], this.slope[c]] = m.textures; });
  }

  update(renderer: THREE.WebGLRenderer, time: number): void {
    this.evolve.u.uTime.value = time;
    this.evolve.render(renderer, this.ping);
    let src = this.ping;
    let dst = this.pong;
    for (let axis = 0; axis < 2; axis++) {
      for (let sub = 2; sub <= N; sub *= 2) {
        const u = this.fft.u;
        u.uA.value = src.texture;
        u.uSub.value = sub;
        u.uVertical.value = axis === 1;
        this.fft.render(renderer, dst);
        [src, dst] = [dst, src];
      }
    }
    this.flip ^= 1;
    const u = this.unpack.u;
    u.uA.value = src.texture;
    u.uFade.value = Math.exp(-Math.max(0, time - this.lastTime) / 3.6);
    this.lastTime = time;
    for (let c = 0; c < CASCADES; c++) {
      u.uCell.value.set(c & 1, c >> 1);
      u.uTwoCells.value = (2 * PATCH_M[c]) / N;
      u.uFold.value = CHOP * BREAK[c] * Math.sqrt(this.spectrum.slopes[c]);
      u.uFoam.value = this.maps[c][this.flip ^ 1].textures[0];
      this.unpack.render(renderer, this.maps[c][this.flip]);
      [this.disp[c], this.slope[c]] = this.maps[c][this.flip].textures;
    }
  }

  /** Surface height (m) at a point, from the biggest waves of the same spectrum. 220 carry a boat; a small buoy needs more. */
  heightAt(x: number, z: number, time: number, count = 220): number {
    const waves = this.spectrum.big;
    let px = x;
    let pz = z;
    let h = 0;
    for (let it = 0; it < 3; it++) {
      h = 0;
      let dx = 0;
      let dz = 0;
      for (let i = 0; i < count && i < waves.length; i++) {
        const w = waves[i];
        const p = w.kx * px + w.kz * pz - w.w * time;
        const c = Math.cos(p);
        const s = Math.sin(p);
        h += 2 * (w.re * c - w.im * s);
        const q = (2 * (w.re * s + w.im * c)) / Math.hypot(w.kx, w.kz);
        dx -= w.kx * q;
        dz -= w.kz * q;
      }
      px = x - CHOP * dx;
      pz = z - CHOP * dz;
    }
    return h;
  }

  /** 4 x the standard deviation of the rendered surface, read back from the GPU. For tests. */
  renderedHs(renderer: THREE.WebGLRenderer): number {
    let v = 0;
    const px = new Uint16Array(N * N * 4);
    for (let c = 0; c < CASCADES; c++) {
      renderer.readRenderTargetPixels(this.maps[c][this.flip], 0, 0, N, N, px, undefined, 0);
      let s = 0;
      let ss = 0;
      for (let i = 0; i < N * N; i++) {
        const h = THREE.DataUtils.fromHalfFloat(px[4 * i + 1]);
        s += h;
        ss += h * h;
      }
      v += ss / (N * N) - (s / (N * N)) ** 2;
    }
    return 4 * Math.sqrt(v);
  }
}
