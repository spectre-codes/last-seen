// One boat, one tank: where to go, which pattern to steer, and home again with something left.
import { expandingSquareTrack, polylineLength, type Pt } from '../model/track.ts';
import { haversineKm, latlonToXyKm, xyKmToLatlon } from '../model/geo.ts';
import { Path, Runs, follow, middle, water } from './drifting.ts';
import { alphaFor, leeway } from './leeway.ts';
import type { Sea } from './sea.ts';

export interface Ask {
  lat: number; lon: number;
  /** Last seen and leaving harbour, ms. */
  seen: number; leave: number;
  harbour: readonly [lat: number, lon: number];
  speedKmh: number; litres: number; litresPerHour: number; reservePct: number;
  what: string; sightKm: number;
}
export interface Leg { trueDeg: number; km: number; minutes: number }
export interface Plan {
  start: Pt; startLatLon: Pt;
  /** Hours after last seen. */
  leaveH: number; arriveH: number; endH: number; homeH: number;
  outKm: number; searchKm: number; homeKm: number; rangeKm: number;
  outDeg: number; homeDeg: number;
  legs: Leg[];
  /** The pattern as the water carries it: hour, km east, km north. */
  boat: [number, number, number][];
  endLatLon: Pt;
  /** Share of the model's runs that this search passes within sight of. */
  share: number;
  /** For each run the hour at which the boat had it in sight, or Infinity. */
  hit: Float32Array;
  litres: number;
}
export type Verdict = { ok: true; plan: Plan } | { ok: false; why: string };

export const LIMIT = { driftH: 72, testedH: 24 } as const;
/** One full turn of the square: legs of 1, 1, 2 and 2 spacings. Less than that is not a search. */
const TURN = 6;
const DEG = 180 / Math.PI;
export const bearing = (a: Pt, b: Pt): number => {
  const [p1, p2, dl] = [a[0] / DEG, b[0] / DEG, (b[1] - a[1]) / DEG];
  return (Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl)) * DEG + 360) % 360;
};

/** Hours of ocean data this search can need. */
export function hoursNeeded(a: Ask): number {
  const range = (a.speedKmh * a.litres) / a.litresPerHour;
  return Math.ceil((a.leave - a.seen) / 3_600_000 + range / a.speedKmh) + 1;
}

export function check(a: Ask): string | null {
  const leaveH = (a.leave - a.seen) / 3_600_000;
  if (![a.lat, a.lon, ...a.harbour].every(Number.isFinite)) return 'Give the last seen point and the harbour, by position or on the map.';
  if (!Number.isFinite(leaveH)) return 'Give the time last seen and the time you leave.';
  if (Math.abs(a.lat) > 70) return 'The app only covers the sea between 70° south and 70° north.';
  if (leaveH < 0) return 'You leave before it was last seen. Check the two times.';
  if (leaveH > LIMIT.driftH) return `That is more than ${LIMIT.driftH} hours of drift. We tested ${LIMIT.testedH}. The app gives no plan for this.`;
  for (const [v, name] of [[a.speedKmh, 'speed'], [a.litres, 'litres on board'], [a.litresPerHour, 'litres per hour'], [a.sightKm, 'distance you can see']] as const) if (!(v > 0)) return `Give the ${name}.`;
  if (!(a.reservePct >= 0 && a.reservePct < 90)) return 'The reserve must be between 0 and 90%.';
  if (hoursNeeded(a) > 24 * 7) return 'That is more than a week at sea. Check litres and litres per hour.';
  return null;
}

/** The runs for this search, long enough for the whole trip. */
export const runsFor = (a: Ask, sea: Sea, n = 20_000): Runs => new Runs(sea, leeway(a.what), Math.max(1, Math.min(Math.ceil(hoursNeeded(a)), Math.floor(sea.hours))), n);

export function plan(a: Ask, sea: Sea, runs: Runs, again = false): Verdict {
  const wrong = check(a);
  if (wrong) return { ok: false, why: wrong };
  const what = leeway(a.what);
  const toXy = (p: readonly [number, number]): Pt => latlonToXyKm(p[0], p[1], a.lat, a.lon);
  const toLatLon = (p: Pt): Pt => xyKmToLatlon(p[0], p[1], a.lat, a.lon);
  const far = (p: Pt): number => { const q = toLatLon(p); return haversineKm(a.harbour[0], a.harbour[1], q[0], q[1]); };
  const leaveH = (a.leave - a.seen) / 3_600_000;
  const end = Math.min(sea.hours, runs.steps);
  const v = a.speedKmh;
  const rangeKm = (v * a.litres * (1 - a.reservePct / 100)) / a.litresPerHour;
  const spacing = 2 * a.sightKm;
  const mid = again ? null : follow(middle(sea, what), [0, 0], 0, end);

  // It keeps drifting while the boat travels: repeat until the hour of arrival and the place agree.
  let arriveH = leaveH;
  let start: Pt = [0, 0];
  for (let k = 0; k < 60; k++) {
    if (mid) start = mid.at(arriveH);
    else if (k < 4) start = fullest(runs, arriveH, Math.sqrt((Math.max(TURN * spacing, rangeKm - 2 * far(start)) * spacing) / Math.PI));
    const next = Math.min(end, leaveH + far(start) / v);
    const close = Math.abs(next - arriveH) < 1e-4;
    arriveH = next;
    if (close && k > 4) break;
  }
  const outKm = far(start);
  // Steered by compass, the pattern moves with the water, as the missing one does.
  const carried: Path = follow(water(sea, alphaFor(what)), start, arriveH, Math.max(arriveH + 0.5, end));
  const whole = expandingSquareTrack(0, 0, Math.max(rangeKm, spacing), spacing);
  const at = (km: number): Pt => {
    const [x, y] = carried.at(arriveH + km / v);
    const [p, q] = along(whole, km);
    return [x + p, y + q];
  };
  const cost = (km: number): number => outKm + km + far(at(km));
  const litresFor = (km: number): number => Math.ceil((km / v) * a.litresPerHour / (1 - a.reservePct / 100));
  if (cost(TURN * spacing) > rangeKm) {
    return { ok: false, why: `This tank is not enough. Going there, one turn of the search and coming home take ${Math.round(cost(TURN * spacing))} km. With ${a.reservePct}% kept back, ${a.litres} litres give ${Math.round(rangeKm)} km. You would need ${litresFor(cost(TURN * spacing))} litres.` };
  }
  let [lo, hi] = [TURN * spacing, Math.max(TURN * spacing, rangeKm - outKm)];
  for (let k = 0; k < 50; k++) { const m = (lo + hi) / 2; if (cost(m) <= rangeKm) lo = m; else hi = m; }
  const searchKm = lo;
  const track = expandingSquareTrack(0, 0, searchKm, spacing);
  const legs = track.slice(1).map((p, i): Leg => {
    const [dx, dy] = [p[0] - track[i][0], p[1] - track[i][1]];
    const km = Math.hypot(dx, dy);
    return { trueDeg: (Math.round(Math.atan2(dx, dy) * DEG) + 360) % 360, km, minutes: (km / v) * 60 };
  }).filter((l) => l.minutes >= 0.5);
  const endH = arriveH + searchKm / v;
  const last = at(searchKm);
  const homeKm = far(last);

  // The boat's way over the ground: the trip out, then every turn, and points between them once every quarter of an hour.
  const boat: [number, number, number][] = [];
  const h0 = toXy(a.harbour);
  const trip = Math.max(1, Math.ceil((arriveH - leaveH) / 0.5));
  for (let k = 0; k <= trip; k++) boat.push([leaveH + ((arriveH - leaveH) * k) / trip, h0[0] + ((start[0] - h0[0]) * k) / trip, h0[1] + ((start[1] - h0[1]) * k) / trip]);
  let km = 0;
  for (let i = 1; i < track.length; i++) {
    const L = polylineLength([track[i - 1], track[i]]);
    const n = Math.max(1, Math.ceil(L / v / 0.25));
    for (let k = 1; k <= n; k++) { const s = km + (L * k) / n; boat.push([arriveH + s / v, ...at(s)]); }
    km += L;
  }
  const hit = runs.seen(boat, a.sightKm);
  const s = toLatLon(start);
  const e = toLatLon(last);
  const hb: Pt = [a.harbour[0], a.harbour[1]];
  return { ok: true, plan: {
    start, startLatLon: s, leaveH, arriveH, endH, homeH: endH + homeKm / v, outKm, searchKm, homeKm, rangeKm,
    outDeg: bearing(hb, s), homeDeg: bearing(e, hb), legs, boat, endLatLon: e, hit, share: runs.share(hit),
    litres: ((outKm + searchKm + homeKm) / v) * a.litresPerHour,
  } };
}

function along(p: readonly Pt[], km: number): Pt {
  for (let i = 1; i < p.length; i++) {
    const L = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
    if (km <= L) return [p[i - 1][0] + ((p[i][0] - p[i - 1][0]) * km) / L, p[i - 1][1] + ((p[i][1] - p[i - 1][1]) * km) / L];
    km -= L;
  }
  return p[p.length - 1];
}

/** We assume that a boat passing within sight sees it 8 times in 10. An assumption, not a measurement. */
export const SEES = 0.8;
/** Looked there, found nothing: the runs that were in sight count for less from now on. */
export function nothingThere(runs: Runs, p: Plan): void {
  for (let i = 0; i < runs.n; i++) if (p.hit[i] < Infinity) runs.weight[i] *= 1 - SEES;
}

/** The place whose surroundings (a disc of `r` km) hold the most of what is left at hour h. */
export function fullest(runs: Runs, h: number, r: number): Pt {
  const { mean, std } = runs.spread(h);
  const half = 3.2 * Math.max(...std, 0.5) + r;
  const N = 96;
  const cell = (2 * half) / N;
  const grid = new Float64Array(N * N);
  for (let i = 0; i < runs.n; i++) {
    const [x, y] = runs.place(i, h);
    const [cx, cy] = [Math.floor((x - mean[0] + half) / cell), Math.floor((y - mean[1] + half) / cell)];
    if (cx >= 0 && cy >= 0 && cx < N && cy < N) grid[cy * N + cx] += runs.weight[i];
  }
  // Sums over rows, so a disc costs one subtraction for each row.
  const sum = new Float64Array(N * (N + 1));
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) sum[y * (N + 1) + x + 1] = sum[y * (N + 1) + x] + grid[y * N + x];
  const R = Math.max(1, Math.round(r / cell));
  let [best, at]: [number, Pt] = [-1, mean];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let s = 0;
    for (let d = -R; d <= R; d++) {
      const yy = y + d;
      if (yy < 0 || yy >= N) continue;
      const w = Math.floor(Math.sqrt(R * R - d * d));
      s += sum[yy * (N + 1) + Math.min(N, x + w + 1)] - sum[yy * (N + 1) + Math.max(0, x - w)];
    }
    if (s > best) [best, at] = [s, [mean[0] - half + (x + 0.5) * cell, mean[1] - half + (y + 0.5) * cell]];
  }
  return at;
}
