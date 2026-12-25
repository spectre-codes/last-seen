// The smallest area that holds a given share of the model runs: everywhere the runs are packed more densely
// than some limit, with the limit set so that exactly that share lies inside.
import { cloudStats } from './cloud.ts';
import type { Pt } from './track.ts';

export interface Region {
  /** Closed outline, km. The last point repeats the first. */
  outline: Pt[];
  areaKm2: number;
  /** Share of the runs that really lie inside the outline, counted one by one. */
  share: number;
  /** Separate patches found. The outline is the largest one. */
  patches: number;
}

const CELL = 1;        // km

export function contains(outline: readonly Pt[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 1; i < outline.length; i++) {
    const [ax, ay] = outline[i - 1];
    const [bx, by] = outline[i];
    if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) inside = !inside;
  }
  return inside;
}

export function polygonArea(p: readonly Pt[]): number {
  let s = 0;
  for (let i = 1; i < p.length; i++) s += p[i - 1][0] * p[i][1] - p[i][0] * p[i - 1][1];
  return Math.abs(s) / 2;
}

/** `xy` holds x, y pairs in km. */
export function densestRegion(xy: ArrayLike<number>, share = 0.5): Region {
  const n = xy.length / 2;
  // Runs are blurred a little before their density is read. The usual rule for how much: spread / n^(1/6).
  const s = cloudStats(xy);
  const soften = Math.max(CELL, Math.sqrt(s.std[0] * s.std[1]) * n ** (-1 / 6));
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) {
    x0 = Math.min(x0, xy[2 * i]); x1 = Math.max(x1, xy[2 * i]);
    y0 = Math.min(y0, xy[2 * i + 1]); y1 = Math.max(y1, xy[2 * i + 1]);
  }
  const pad = soften * 4;
  x0 -= pad; y0 -= pad;
  const w = Math.ceil((x1 + pad - x0) / CELL) + 1;
  const h = Math.ceil((y1 + pad - y0) / CELL) + 1;
  let grid = new Float64Array(w * h);
  // Each run is shared between the four grid points around it.
  const spot = (i: number): [number, number, number] => {
    const gx = (xy[2 * i] - x0) / CELL;
    const gy = (xy[2 * i + 1] - y0) / CELL;
    const [c, r] = [Math.floor(gx), Math.floor(gy)];
    return [r * w + c, gx - c, gy - r];
  };
  for (let i = 0; i < n; i++) {
    const [k, fx, fy] = spot(i);
    grid[k] += (1 - fx) * (1 - fy); grid[k + 1] += fx * (1 - fy);
    grid[k + w] += (1 - fx) * fy; grid[k + w + 1] += fx * fy;
  }
  const reach = Math.ceil((soften * 3.5) / CELL);
  const kernel = Array.from({ length: 2 * reach + 1 }, (_, i) => Math.exp(-0.5 * (((i - reach) * CELL) / soften) ** 2));
  const sum = kernel.reduce((a, b) => a + b, 0);
  for (const [dx, dy] of [[1, 0], [0, 1]]) {
    const out = new Float64Array(w * h);
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
      let v = 0;
      for (let j = -reach; j <= reach; j++) {
        const cc = c + j * dx;
        const rr = r + j * dy;
        if (cc >= 0 && cc < w && rr >= 0 && rr < h) v += kernel[j + reach] * grid[rr * w + cc];
      }
      out[r * w + c] = v / sum;
    }
    grid = out;
  }
  const dens = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const [k, fx, fy] = spot(i);
    dens[i] = (grid[k] * (1 - fx) + grid[k + 1] * fx) * (1 - fy) + (grid[k + w] * (1 - fx) + grid[k + w + 1] * fx) * fy;
  }
  const level = dens.slice().sort()[Math.floor(n * (1 - share))];
  const loops = contour(grid, w, h, level).map((l) => l.map(([c, r]): Pt => [x0 + c * CELL, y0 + r * CELL]));
  loops.sort((a, b) => polygonArea(b) - polygonArea(a));
  const outline = loops[0];
  let inside = 0;
  for (let i = 0; i < n; i++) if (contains(outline, xy[2 * i], xy[2 * i + 1])) inside++;
  return { outline, areaKm2: polygonArea(outline), share: inside / n, patches: loops.length };
}

/** Marching squares: closed loops where the grid crosses `level`, in grid units. */
function contour(g: Float64Array, w: number, h: number, level: number): Pt[][] {
  const next = new Map<number, number>();
  const at = new Map<number, Pt>();
  // Every grid edge has a number: 2k is the edge from point k to the right, 2k + 1 the one upwards.
  const cut = (k: number, up: boolean): number => {
    const id = 2 * k + (up ? 1 : 0);
    if (!at.has(id)) {
      const t = (level - g[k]) / (g[k + (up ? w : 1)] - g[k]);
      at.set(id, [(k % w) + (up ? 0 : t), Math.floor(k / w) + (up ? t : 0)]);
    }
    return id;
  };
  for (let r = 0; r < h - 1; r++) for (let c = 0; c < w - 1; c++) {
    const k = r * w + c;
    const [a, b, d, e] = [g[k] >= level, g[k + 1] >= level, g[k + w + 1] >= level, g[k + w] >= level];
    // Edges in order round the cell. A line enters where the inside is on its left.
    const s = [a !== b ? cut(k, false) : -1, b !== d ? cut(k + 1, true) : -1, d !== e ? cut(k + w, false) : -1, e !== a ? cut(k, true) : -1];
    const corner = [a, b, d, e];
    for (let i = 0; i < 4; i++) {
      if (s[i] < 0 || !corner[i]) continue;          // leaves the inside through edge i
      for (let j = 1; j < 4; j++) {
        const q = (i + 4 - j) % 4;
        if (s[q] >= 0) { next.set(s[i], s[q]); break; }
      }
    }
  }
  const loops: Pt[][] = [];
  while (next.size) {
    const first = next.keys().next().value!;
    const loop: Pt[] = [];
    let id: number | undefined = first;
    while (id !== undefined && next.has(id)) {
      loop.push(at.get(id)!);
      const to: number = next.get(id)!;
      next.delete(id);
      id = to;
    }
    loop.push(loop[0]);
    loops.push(loop);
  }
  return loops;
}
