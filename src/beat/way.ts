// A boat turns in a curve, not on the spot: the same way with its corners rounded, and where a boat is on it.
import { polylineLength, type Pt } from '../model/track.ts';

export interface Way { pts: Pt[]; km: number }

/** Only for the picture. What a search finds is worked out on the exact track. */
export function rounded(track: readonly Pt[]): Way {
  // Two more points on each leg, a little way from its corners, keep the legs straight and the curves small.
  const pts: [number, number, boolean][] = [];
  track.forEach((p, i) => {
    const b = track[i + 1];
    pts.push([...p, i > 0 && !!b]);
    if (!b) return;
    const l = Math.hypot(b[0] - p[0], b[1] - p[1]);
    if (l < 2.6) return;
    for (const m of [1.1, l - 1.1]) pts.push([p[0] + ((b[0] - p[0]) * m) / l, p[1] + ((b[1] - p[1]) * m) / l, false]);
  });
  const line = smoothSoft(pts);
  return { pts: line, km: polylineLength(line) };
}
/** Rounds the corners marked soft without moving anything else. */
function smoothSoft(pts: readonly [number, number, boolean][]): Pt[] {
  const out: Pt[] = [];
  pts.forEach(([x, y, soft], i) => {
    if (!soft) { out.push([x, y]); return; }
    const [a, b] = [pts[i - 1], pts[i + 1]];
    for (let k = 0; k <= 6; k++) {
      const t = k / 6;
      const [p, q, r] = [(1 - t) * (1 - t), 2 * t * (1 - t), t * t];
      const [ax, ay, bx, by] = [(a[0] + x) / 2, (a[1] + y) / 2, (b[0] + x) / 2, (b[1] + y) / 2];
      out.push([p * ax + q * x + r * bx, p * ay + q * y + r * by]);
    }
  });
  return out;
}

/** The first part of a way, and the end of it: place, and compass heading in radians. */
export function along(way: Way, share: number): { at: Pt; heading: number; done: Pt[] } {
  let left = Math.min(1, Math.max(0, share)) * way.km;
  const done: Pt[] = [way.pts[0]];
  for (let i = 1; i < way.pts.length; i++) {
    const [a, b] = [way.pts[i - 1], way.pts[i]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < 1e-9) continue;
    if (l >= left || i === way.pts.length - 1) {
      const f = Math.min(1, left / l);
      const at: Pt = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
      done.push(at);
      return { at, heading: Math.atan2(b[0] - a[0], b[1] - a[1]), done };
    }
    done.push(b);
    left -= l;
  }
  return { at: way.pts.at(-1)!, heading: 0, done };
}
