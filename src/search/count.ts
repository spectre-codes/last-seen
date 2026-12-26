// Where the runs of the model lie: counted on a square grid, smoothed, 1 in the fullest cell.
import type { Pt } from '../model/track.ts';

/** Cells to a side. */
export const N = 144;
export interface Counted { x: number; y: number; half: number }

/** Returns the count in the fullest cell. With `least`, a count that stays under it is drawn that much darker. */
export function countRuns(out: Float32Array, runs: number, place: (i: number) => Pt, weight: (i: number) => number, { x, y, half }: Counted, least = 0): number {
  let a = new Float32Array(N * N);
  for (let i = 0; i < runs; i++) {
    const p = place(i);
    const [ix, iy] = [Math.round(((p[0] - x) / half * 0.5 + 0.5) * N - 0.5), Math.round(((p[1] - y) / half * 0.5 + 0.5) * N - 0.5)];
    if (ix >= 0 && iy >= 0 && ix < N && iy < N) a[iy * N + ix] += weight(i);
  }
  const k = Array.from({ length: 13 }, (_, i) => Math.exp(-0.5 * ((i - 6) / 2.4) ** 2));
  for (const step of [1, N]) {
    const b = new Float32Array(N * N);
    for (let i = 0; i < b.length; i++) { let s = 0; for (let j = -6; j <= 6; j++) s += (a[i + j * step] ?? 0) * k[j + 6]; b[i] = s; }
    a = b;
  }
  let top = 0;
  for (const v of a) if (v > top) top = v;
  const one = Math.max(top, least);
  for (let i = 0; i < a.length; i++) out[i] = one ? a[i] / one : 0;
  return top;
}
