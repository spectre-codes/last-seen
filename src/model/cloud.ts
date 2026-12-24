// CPU version of the uncertainty cloud (simulate_physical_mc_ensemble in the reference).
// The app normally runs this on the GPU (src/gpu/cloudSim.ts); this is the check and the fallback.
import { LOCKED, sampleCurrentUv, type PreparedCase } from './drift.ts';

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Standard normal numbers (Box-Muller). */
export function gaussian(rand: () => number): () => number {
  let spare: number | null = null;
  return () => {
    if (spare !== null) {
      const s = spare;
      spare = null;
      return s;
    }
    const r = Math.sqrt(-2 * Math.log(1 - rand()));
    const a = 2 * Math.PI * rand();
    spare = r * Math.sin(a);
    return r * Math.cos(a);
  };
}

/**
 * Runs n particles and returns a snapshot of all positions after every step:
 * (steps + 1) blocks of n (x, y) pairs in km.
 */
export function simulateCloudCpu(p: PreparedCase, n: number, seed = 1, steps: number = LOCKED.cloudSteps): Float32Array {
  const g = gaussian(mulberry32(seed));
  const dt = (p.tEndH - p.tStartH) / steps;
  const rw = LOCKED.sigmaRwKmSqrtH * Math.sqrt(dt);
  const out = new Float32Array((steps + 1) * n * 2);
  for (let i = 0; i < n; i++) {
    const m = LOCKED.alphaC * Math.min(2.5, Math.max(0.15, 1 + LOCKED.sigmaSpeed * g()));
    const a = (LOCKED.sigmaDeg * g() * Math.PI) / 180;
    const ca = m * Math.cos(a);
    const sa = m * Math.sin(a);
    const eu = LOCKED.sigmaEddyKmh * g();
    const ev = LOCKED.sigmaEddyKmh * g();
    let x = 0;
    let y = 0;
    for (let k = 0; k < steps; k++) {
      const t = p.tStartH + k * dt;
      const [u1, v1] = sampleCurrentUv(p, x, y, t);
      const xm = x + 0.5 * dt * (u1 * ca - v1 * sa + eu);
      const ym = y + 0.5 * dt * (u1 * sa + v1 * ca + ev);
      const [u2, v2] = sampleCurrentUv(p, xm, ym, t + 0.5 * dt);
      x += dt * (u2 * ca - v2 * sa + eu) + rw * g();
      y += dt * (u2 * sa + v2 * ca + ev) + rw * g();
      const o = ((k + 1) * n + i) * 2;
      out[o] = x;
      out[o + 1] = y;
    }
  }
  return out;
}

export interface CloudStats { mean: [number, number]; std: [number, number] }

export function cloudStats(xy: ArrayLike<number>, n = xy.length / 2, offset = 0): CloudStats {
  let sx = 0, sy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    const x = xy[offset + 2 * i];
    const y = xy[offset + 2 * i + 1];
    sx += x; sy += y; sxx += x * x; syy += y * y;
  }
  const mx = sx / n;
  const my = sy / n;
  return { mean: [mx, my], std: [Math.sqrt(sxx / n - mx * mx), Math.sqrt(syy / n - my * my)] };
}

/** Largest relative difference: the means against the drift length, the spreads against each other. */
export function cloudDifference(a: CloudStats, b: CloudStats): { mean: number; spread: number } {
  return {
    mean: Math.hypot(a.mean[0] - b.mean[0], a.mean[1] - b.mean[1]) / Math.hypot(...b.mean),
    spread: Math.max(Math.abs(a.std[0] / b.std[0] - 1), Math.abs(a.std[1] / b.std[1] - 1)),
  };
}
