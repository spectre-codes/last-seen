// Port of the search tracks in reference/evaluate_last_seen.py. Units: km.
export type Pt = [number, number];

export const SIGHT_KM = 2;
export const SPACING_KM = 4;
export const TANK_KM = 120;

export function polylineLength(pts: readonly Pt[]): number {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return s;
}

export function truncatePolyline(pts: readonly Pt[], maxLen: number): Pt[] {
  const out: Pt[] = [[...pts[0]]];
  let rem = maxLen;
  for (let i = 0; i < pts.length - 1; i++) {
    const dx = pts[i + 1][0] - pts[i][0];
    const dy = pts[i + 1][1] - pts[i][1];
    const L = Math.hypot(dx, dy);
    if (L <= 1e-12) continue;
    if (L <= rem) {
      out.push([...pts[i + 1]]);
      rem -= L;
      if (rem <= 1e-9) break;
    } else {
      const f = rem / L;
      out.push([pts[i][0] + f * dx, pts[i][1] + f * dy]);
      break;
    }
  }
  return out;
}

/** A point of a route. `soft` marks a corner drawn by hand, which may be rounded. */
export type RoutePt = readonly [x: number, y: number, soft?: boolean];

/** Takes the shake out of a hand-drawn line: soft points move at most 0.25 km, then their corners are rounded. */
export function smoothDrawn(pts: readonly RoutePt[]): Pt[] {
  let p: RoutePt[] = pts.map((q, i) => {
    if (!q[2] || i === 0 || i === pts.length - 1) return q;
    const dx = (pts[i - 1][0] + pts[i + 1][0]) / 4 - q[0] / 2;
    const dy = (pts[i - 1][1] + pts[i + 1][1]) / 4 - q[1] / 2;
    const f = Math.min(1, 0.25 / Math.max(Math.hypot(dx, dy), 1e-9));
    return [q[0] + f * dx, q[1] + f * dy, true];
  });
  for (let pass = 0; pass < 2; pass++) {
    const out: RoutePt[] = [];
    p.forEach((q, i) => {
      if (!q[2] || i === 0 || i === p.length - 1) { out.push(q); return; }
      const [a, b] = [p[i - 1], p[i + 1]];
      out.push([q[0] + 0.25 * (a[0] - q[0]), q[1] + 0.25 * (a[1] - q[1]), true], [q[0] + 0.25 * (b[0] - q[0]), q[1] + 0.25 * (b[1] - q[1]), true]);
    });
    p = out;
  }
  return p.map(([x, y]): Pt => [x, y]);
}

/** Standard expanding square, first leg north, then east, south, west. */
export function expandingSquareTrack(cx: number, cy: number, fuelKm: number = TANK_KM, spacingKm: number = SPACING_KM): Pt[] {
  const dirs: Pt[] = [[0, 1], [1, 0], [0, -1], [-1, 0]];
  const pts: Pt[] = [[cx, cy]];
  let x = cx;
  let y = cy;
  let total = 0;
  let mult = 1;
  let d = 0;
  while (total < fuelKm - 1e-9) {
    for (let k = 0; k < 2; k++) {
      const leg = mult * spacingKm;
      x += dirs[d % 4][0] * leg;
      y += dirs[d % 4][1] * leg;
      pts.push([x, y]);
      total += leg;
      d++;
      if (total >= fuelKm - 1e-9) break;
    }
    mult++;
  }
  return truncatePolyline(pts, fuelKm);
}

/** The same track, but the boat first pays the fuel to get there from `origin`. */
export function transitAdjustedTrack(origin: Pt, target: readonly Pt[], fuelKm: number = TANK_KM): Pt[] {
  return truncatePolyline([origin, ...target], fuelKm);
}

export interface Closest { dist: number; along: number }

/** Closest approach of a track to a point, and how far along the track it happens. */
export function closestApproach(px: number, py: number, track: readonly Pt[]): Closest {
  let best = Infinity;
  let along = 0;
  let run = 0;
  for (let i = 0; i < track.length - 1; i++) {
    const [ax, ay] = track[i];
    const dx = track[i + 1][0] - ax;
    const dy = track[i + 1][1] - ay;
    const l2 = dx * dx + dy * dy;
    const t = l2 <= 1e-12 ? 0 : Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / l2));
    const d2 = (px - (ax + t * dx)) ** 2 + (py - (ay + t * dy)) ** 2;
    if (d2 < best) {
      best = d2;
      along = run + t * Math.sqrt(l2);
    }
    run += Math.sqrt(l2);
  }
  return { dist: Math.sqrt(best), along };
}

/** How far along the track a point first comes within `r` km, or null if it never does. */
export function firstWithin(px: number, py: number, track: readonly Pt[], r: number = SIGHT_KM): number | null {
  let run = 0;
  for (let i = 0; i < track.length - 1; i++) {
    const [ax, ay] = track[i];
    const dx = track[i + 1][0] - ax;
    const dy = track[i + 1][1] - ay;
    const L = Math.hypot(dx, dy);
    const [ox, oy] = [px - ax, py - ay];
    if (Math.hypot(ox, oy) <= r) return run;
    if (L > 1e-12) {
      const mid = (ox * dx + oy * dy) / L;            // along this leg, where the point is abeam
      const off2 = ox * ox + oy * oy - mid * mid;
      if (off2 <= r * r) {
        const s = mid - Math.sqrt(r * r - off2);
        if (s >= 0 && s <= L) return run + s;
      }
    }
    run += L;
  }
  return null;
}

export function minDistPointsToPolyline(points: readonly Pt[], track: readonly Pt[]): number[] {
  return points.map(([x, y]) => closestApproach(x, y, track).dist);
}
