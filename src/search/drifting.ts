// Where the missing one may be, hour by hour, and how much of that a search has looked at. Km and hours from the last seen point.
import { gaussian, mulberry32 } from '../model/cloud.ts';
import { LOCKED, sampleCurrentUv } from '../model/drift.ts';
import type { Pt } from '../model/track.ts';
import { CMS, alphaFor, type Leeway } from './leeway.ts';
import { windAt, type Sea } from './sea.ts';

type Flow = (x: number, y: number, h: number) => [number, number];
/** The water's own movement, km/h. */
export const water = (s: Sea, alpha: number): Flow => (x, y, h) => {
  const [u, v] = sampleCurrentUv(s.prepared, x, y, s.t0 + h);
  return [alpha * u, alpha * v];
};
/** The middle of the drift: the water, and the wind straight behind. To which side it goes nobody knows. */
export const middle = (s: Sea, l: Leeway): Flow => {
  const w = water(s, alphaFor(l));
  return (x, y, h) => {
    const [u, v] = w(x, y, h);
    const [a, b] = windAt(s, h);
    return [u + l.down * CMS * a, v + l.down * CMS * b];
  };
};

/** A path from `at` through a flow, in steps of half an hour as in the test. */
export class Path {
  readonly from: number;
  readonly dt: number;
  readonly pts: Pt[];
  constructor(from: number, dt: number, pts: Pt[]) { [this.from, this.dt, this.pts] = [from, dt, pts]; }
  at(h: number): Pt {
    const k = Math.min(Math.max((h - this.from) / this.dt, 0), this.pts.length - 1);
    const i = Math.min(Math.floor(k), Math.max(0, this.pts.length - 2));
    const [a, b, f] = [this.pts[i], this.pts[i + 1] ?? this.pts[i], k - i];
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  }
}
export function follow(flow: Flow, at: Pt, from: number, to: number, dt = 0.5): Path {
  const n = Math.max(1, Math.ceil((to - from) / dt - 1e-9));
  const pts: Pt[] = [[...at]];
  let [x, y] = at;
  for (let k = 0; k < n; k++) {
    const h = from + k * dt;
    const [u1, v1] = flow(x, y, h);
    const [u2, v2] = flow(x + 0.5 * dt * u1, y + 0.5 * dt * v1, h + 0.5 * dt);
    x += dt * u2;
    y += dt * v2;
    pts.push([x, y]);
  }
  return new Path(from, dt, pts);
}

/** Many runs of the model with random errors, every hour's places kept. */
export class Runs {
  /** (steps + 1) blocks of n (x, y) pairs. */
  readonly xy: Float32Array;
  /** What is left of each run after the searches that found nothing. */
  readonly weight: Float32Array;

  readonly steps: number;
  readonly n: number;

  constructor(sea: Sea, what: Leeway, steps: number, n = 20_000, seed = 1) {
    [this.steps, this.n] = [steps, n];
    const g = gaussian(mulberry32(seed));
    const alpha = alphaFor(what);
    const rw = LOCKED.sigmaRwKmSqrtH;
    const p = sea.prepared;
    const wind = Array.from({ length: 2 * steps + 1 }, (_, k) => windAt(sea, k / 2));
    this.weight = new Float32Array(n).fill(1);
    const out = this.xy = new Float32Array((steps + 1) * n * 2);
    for (let i = 0; i < n; i++) {
      // The errors of the current, sized on 55 other buoys. The same draws in the same order as simulateCloudCpu.
      const m = alpha * Math.min(2.5, Math.max(0.15, 1 + LOCKED.sigmaSpeed * g()));
      const a = (LOCKED.sigmaDeg * g() * Math.PI) / 180;
      const [ca, sa] = [m * Math.cos(a), m * Math.sin(a)];
      let eu = LOCKED.sigmaEddyKmh * g();
      let ev = LOCKED.sigmaEddyKmh * g();
      // The wind: rate and spread drawn once for each run; half of them go to the right of the wind, half to the left.
      let [down, downFix, cross, crossFix] = [0, 0, 0, 0];
      if (what.down > 0) {
        let e: number;
        do e = what.downStd * g(); while (what.down + e / 20 < 0);
        const c = what.crossStd * g();
        const side = i % 2 ? 1 : -1;
        [down, downFix, cross, crossFix] = [(what.down + e / 20) * CMS, (e / 2) * CMS, side * (what.cross + c / 20) * CMS, side * (c / 2) * CMS];
      }
      let x = 0;
      let y = 0;
      for (let k = 0; k < steps; k++) {
        const vel = (px: number, py: number, half: number): [number, number] => {
          const [u, v] = sampleCurrentUv(p, px, py, sea.t0 + k + half / 2);
          let [ru, rv] = [u * ca - v * sa + eu, u * sa + v * ca + ev];
          if (down) {
            const [a1, b1] = wind[2 * k + half];
            const s = Math.hypot(a1, b1) || 1;
            const [d, c] = [down + downFix / s, cross + crossFix / s];
            ru += d * a1 + c * b1;  // right of the wind: (b, -a)
            rv += d * b1 - c * a1;
          }
          return [ru, rv];
        };
        const [u1, v1] = vel(x, y, 0);
        const [u2, v2] = vel(x + 0.5 * u1, y + 0.5 * v1, 1);
        x += u2 + rw * g();
        y += v2 + rw * g();
        const o = ((k + 1) * n + i) * 2;
        out[o] = x;
        out[o + 1] = y;
      }
    }
  }

  place(i: number, h: number): Pt {
    const k = Math.min(Math.max(h, 0), this.steps);
    const j = Math.min(Math.floor(k), this.steps - 1);
    const f = k - j;
    const [a, b] = [(j * this.n + i) * 2, ((j + 1) * this.n + i) * 2];
    return [this.xy[a] + (this.xy[b] - this.xy[a]) * f, this.xy[a + 1] + (this.xy[b + 1] - this.xy[a + 1]) * f];
  }

  /** The hour at which a boat came within `sight` km of each run, or Infinity. `boat`: hour, x, y at every turn and at least once an hour. */
  seen(boat: readonly (readonly [h: number, x: number, y: number])[], sight: number): Float32Array {
    const hit = new Float32Array(this.n).fill(Infinity);
    const s2 = sight * sight;
    for (let i = 0; i < this.n; i++) {
      let [px, py] = this.place(i, boat[0][0]);
      let [dx, dy] = [px - boat[0][1], py - boat[0][2]];
      for (let k = 1; k < boat.length; k++) {
        [px, py] = this.place(i, boat[k][0]);
        const [ex, ey] = [px - boat[k][1], py - boat[k][2]];
        const [vx, vy] = [ex - dx, ey - dy];
        const l2 = vx * vx + vy * vy;
        const t = l2 > 1e-12 ? Math.min(1, Math.max(0, -(dx * vx + dy * vy) / l2)) : 0;
        if ((dx + t * vx) ** 2 + (dy + t * vy) ** 2 <= s2) { hit[i] = boat[k - 1][0] + t * (boat[k][0] - boat[k - 1][0]); break; }
        [dx, dy] = [ex, ey];
      }
    }
    return hit;
  }
  share(hit: Float32Array): number {
    let [a, b] = [0, 0];
    for (let i = 0; i < this.n; i++) { b += this.weight[i]; if (hit[i] < Infinity) a += this.weight[i]; }
    return a / b;
  }

  /** Middle and spread of what is left at hour h. */
  spread(h: number): { mean: Pt; std: Pt } {
    let [w, sx, sy, sxx, syy] = [0, 0, 0, 0, 0];
    for (let i = 0; i < this.n; i++) {
      const [x, y] = this.place(i, h);
      const k = this.weight[i];
      w += k; sx += k * x; sy += k * y; sxx += k * x * x; syy += k * y * y;
    }
    const [mx, my] = [sx / w, sy / w];
    return { mean: [mx, my], std: [Math.sqrt(Math.max(0, sxx / w - mx * mx)), Math.sqrt(Math.max(0, syy / w - my * my))] };
  }
}
