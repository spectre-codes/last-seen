// The coast: Natural Earth 1:50m, for the picture and for "does this way cross land?". Not for navigation.
import { latlonToXyKm } from '../model/geo.ts';
import type { Pt } from '../model/track.ts';

export interface Ring { pts: Pt[]; box: [w: number, s: number, e: number, n: number] }

export function readLand(b: ArrayBuffer): Ring[] {
  const n = new DataView(b).getInt32(0, true);
  const sizes = new Int32Array(b, 4, n);
  const p = new Int16Array(b, 4 + 4 * n);
  let o = 0;
  return Array.from(sizes, (m) => {
    const pts: Pt[] = [];
    const box: Ring['box'] = [180, 90, -180, -90];
    for (let i = 0; i < m; i++, o += 2) {
      const [x, y] = [p[o] / 180, p[o + 1] / 180];
      pts.push([x, y]);
      box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
    }
    return { pts, box };
  });
}

export function onLand(rings: readonly Ring[], lat: number, lon: number): boolean {
  let inside = false;
  for (const { pts, box } of rings) {
    if (lon < box[0] || lon > box[2] || lat < box[1] || lat > box[3]) continue;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [a, b] = [pts[i], pts[j]];
      if (a[1] > lat !== b[1] > lat && lon < ((b[0] - a[0]) * (lat - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
  }
  return inside;
}

/** Whether a way over the ground (lat, lon) crosses land. The first and last `skip` km are left out: a harbour lies on the coast. */
export function crossesLand(rings: readonly Ring[], way: readonly (readonly [number, number])[], skip = 6): boolean {
  const [a, b] = [way[0], way[way.length - 1]];
  const near = (p: readonly [number, number], q: readonly [number, number]): boolean => Math.hypot(...latlonToXyKm(p[0], p[1], q[0], q[1])) < skip;
  for (let i = 1; i < way.length; i++) {
    const L = Math.hypot(...latlonToXyKm(way[i][0], way[i][1], way[i - 1][0], way[i - 1][1]));
    const n = Math.max(1, Math.ceil(L / 1.5));
    for (let k = 0; k <= n; k++) {
      const p = [way[i - 1][0] + ((way[i][0] - way[i - 1][0]) * k) / n, way[i - 1][1] + ((way[i][1] - way[i - 1][1]) * k) / n] as const;
      if (!near(p, a) && !near(p, b) && onLand(rings, ...p)) return true;
    }
  }
  return false;
}

/** The land within `km` of a point, as closed rings in km east and north of it. */
export function landNear(rings: readonly Ring[], lat: number, lon: number, km: number): Pt[][] {
  const out: Pt[][] = [];
  const dLat = km / 111;
  const dLon = Math.min(180, km / (111 * Math.max(0.2, Math.cos((lat * Math.PI) / 180))));
  for (const { pts, box } of rings) {
    if (box[3] < lat - dLat || box[1] > lat + dLat) continue;
    if (box[2] - box[0] < 180 && ![0, 360, -360].some((s) => box[0] + s < lon + dLon && box[2] + s > lon - dLon)) continue;
    // Unwrap round the point's own meridian, then cut to the box, one side after the other.
    let ring: Pt[] = [];
    let last = NaN;
    for (const [x, y] of pts) {
      let d = x - lon;
      if (Number.isNaN(last)) d = ((d + 540) % 360) - 180; else d += 360 * Math.round((last - d) / 360);
      last = d;
      ring.push([d * 111.3195 * Math.cos((lat * Math.PI) / 180), (y - lat) * 111.1329]);
    }
    for (const [axis, sign] of [[0, 1], [0, -1], [1, 1], [1, -1]] as const) {
      const cut: Pt[] = [];
      const inside = (p: Pt): boolean => sign * p[axis] <= km;
      ring.forEach((p, i) => {
        const q = ring[(i + ring.length - 1) % ring.length];
        if (inside(p) !== inside(q)) {
          const t = (sign * km - q[axis]) / (p[axis] - q[axis]);
          cut.push([q[0] + t * (p[0] - q[0]), q[1] + t * (p[1] - q[1])]);
        }
        if (inside(p)) cut.push(p);
      });
      ring = cut;
    }
    if (ring.length > 2) out.push(ring);
  }
  return out;
}
