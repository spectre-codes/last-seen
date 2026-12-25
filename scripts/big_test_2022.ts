// The big test: 23,338 drifts of 2022 through the app's own model and the app's own searches, with its locked settings.
//   node scripts/big_test_2022.ts check     only the two checks that come before it
//   node scripts/big_test_2022.ts           the checks, then all of 2022; writes result.json and cases_result.csv
// Nothing of the app is copied here. This file only turns a drift into the input that evaluateBuoy() takes, the function
// that also runs the 173 again on the proof page, and counts what comes back. The 173 go through the same door.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { mulberry32 } from '../src/model/cloud.ts';
import { LOCKED, integrateDrift, prepareCase, type BuoyCase, type StencilTag } from '../src/model/drift.ts';
import { evaluateBuoy, median } from '../src/model/evaluate.ts';
import { latlonToXyKm } from '../src/model/geo.ts';
import { SIGHT_KM, SPACING_KM, TANK_KM, closestApproach, expandingSquareTrack } from '../src/model/track.ts';
import { stencil } from '../src/search/sea.ts';

const ROOT = new URL('../', import.meta.url);
const DIR = 'data/big-test-2022/';
const text = (f: string): string => readFileSync(new URL(f, ROOT), 'utf8');
const csv = (f: string): Record<string, string>[] => {
  const [head, ...rows] = text(f).trim().split(/\r?\n/).map((l) => l.split(','));
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
};

/** One drift, whatever its year. The current is in m/s towards east (u) and north (v), one value an hour from `hours[0]`. */
export interface Drift {
  id: string; start: string; end: string;
  lat0: number; lon0: number; latTrue: number; lonTrue: number;
  hours: string[];
  points: Partial<Record<StencilTag, { lat: number; lon: number; u: number[]; v: number[] }>>;
}

/** The door: every drift of both tests goes through here. The app wants speed in km/h and the direction it flows to. */
export function toApp(d: Drift): BuoyCase {
  const marine_stencil = Object.fromEntries(Object.entries(d.points).map(([tag, p]) => [tag, {
    lat: p.lat, lon: p.lon,
    vel_kmh: p.u.map((u, i) => 3.6 * Math.sqrt(u * u + p.v[i] * p.v[i])),
    dir_deg: p.u.map((u, i) => (Math.atan2(u, p.v[i]) * 180) / Math.PI),
  }]));
  return {
    platform_code: d.id, day: d.start.slice(0, 10), basin: '', t_start: d.start, t_end: d.end,
    lat0: d.lat0, lon0: d.lon0, lat_true: d.latTrue, lon_true: d.lonTrue,
    dt_fcst_h: (Date.parse(d.end) - Date.parse(d.start)) / 3_600_000, hours_utc: d.hours, marine_stencil, coastal_stencil_nulls: [],
  };
}

export interface Scored { id: string; start: string; dx: number; dy: number; stayKm: number; missKm: number; seen: boolean; app: boolean; refused?: string }

type Place = Pick<Drift, 'lat0' | 'lon0' | 'latTrue' | 'lonTrue'>;
export const truth = (d: Place): [number, number] => latlonToXyKm(d.latTrue, d.lonTrue, d.lat0, d.lon0);
/** The search round the last seen point alone. It needs no current, so it also works where the app has nothing to go by. */
export const foundLastSeen = (d: Place): boolean => closestApproach(...truth(d), expandingSquareTrack(0, 0, TANK_KM)).dist <= SIGHT_KM;

export function score(d: Drift): Scored {
  try {
    const c = toApp(d);
    const r = evaluateBuoy(c);
    const [dx, dy] = integrateDrift(prepareCase(c));
    if (![dx, dy, r.missKm].every(Number.isFinite)) throw new Error('no number came out');
    return { id: d.id, start: d.start, dx, dy, stayKm: r.driftKm, missKm: r.missKm, seen: r.foundA, app: r.foundB };
  } catch (e) {
    return { id: d.id, start: d.start, dx: NaN, dy: NaN, stayKm: NaN, missKm: NaN, seen: foundLastSeen(d), app: false, refused: (e as Error).message };
  }
}

/** One of the 173, its current turned from speed and direction into u and v. A point without data stays without. */
export function from2026(c: BuoyCase): Drift {
  const points = Object.fromEntries(Object.entries(c.marine_stencil).map(([tag, s]) => {
    const part = (f: (rad: number) => number): number[] => s.vel_kmh.map((v, i) => (v / 3.6) * f((s.dir_deg[i] * Math.PI) / 180));
    return [tag, { lat: s.lat, lon: s.lon, u: part(Math.sin), v: part(Math.cos) }];
  }));
  return { id: c.platform_code, start: c.t_start, end: c.t_end, lat0: c.lat0, lon0: c.lon0, latTrue: c.lat_true, lonTrue: c.lon_true, hours: c.hours_utc, points };
}

const HOURS = 25;
const POINTS: readonly StencilTag[] = ['C', 'N', 'S', 'E', 'W']; // in the order of the file
export const rows2022 = (): Record<string, string>[] => csv(`${DIR}cases.csv`);
export const dropped2022 = (): Place[] => csv(`${DIR}dropped_cases.csv`).map(place);
export const currents2022 = (): Buffer => gunzipSync(readFileSync(new URL(`${DIR}currents.i8.gz`, ROOT)));
export const sha256 = (b: Buffer): string => createHash('sha256').update(b).digest('hex');
const place = (r: Record<string, string>): Place => ({ lat0: +r.lat0, lon0: +r.lon0, latTrue: +r.lat_true_24h, lonTrue: +r.lon_true_24h });

/** The drifts of 2022, as data/big-test-2022/README.md lays them out. */
export function read2022(): Drift[] {
  const raw = currents2022();
  const cur = new Int8Array(raw.buffer, raw.byteOffset, raw.byteLength);
  const rows = rows2022();
  if (cur.length !== rows.length * 2 * POINTS.length * HOURS) throw new Error('the currents and the cases do not belong together');
  if (cur.includes(-128)) throw new Error('a current is missing');
  return rows.map((r) => {
    const [at, from] = [place(r), Date.parse(r.start_utc)];
    const where = stencil(at.lat0, at.lon0);
    const part = (component: number, p: number): number[] => {
      const k = +r.index * 250 + (component * 5 + p) * HOURS;
      return Array.from(cur.subarray(k, k + HOURS), (b) => b / 20);
    };
    const iso = (h: number): string => new Date(from + h * 3_600_000).toISOString();
    return {
      ...at, id: r.buoy_id, start: r.start_utc, end: iso(24).replace('.000', ''), hours: Array.from({ length: HOURS }, (_, h) => iso(h).slice(0, 16)),
      points: Object.fromEntries(POINTS.map((tag, p) => { const { lat, lon } = where.find((w) => w.tag === tag)!; return [tag, { lat, lon, u: part(0, p), v: part(1, p) }]; })),
    };
  });
}

/** How far the true positions of 2022 lie from the simple formula in cases.csv, km. */
export function truthGap(): { median: number; largest: number; largestPct: number } {
  const all = rows2022().map((r) => {
    const [x, y] = truth(place(r));
    const km = Math.hypot(x - +r.true_dx_km, y - +r.true_dy_km);
    return { km, pct: (100 * km) / Math.hypot(+r.true_dx_km, +r.true_dy_km) };
  });
  const most = all.reduce((a, b) => (b.km > a.km ? b : a));
  return { median: median(all.map((a) => a.km)), largest: most.km, largestPct: most.pct };
}

/** The 173 through the same door, against the reference file: both counts, and the buoys that come out differently. */
export function check173(): { seen: number; app: number; n: number; differ: string[]; largestKm: number } {
  const { test } = JSON.parse(text('data/real_buoy_dataset_2026.json')) as { test: BuoyCase[] };
  const ref = csv('data/last_seen_test_buoys.csv');
  const got = test.map((c) => score(from2026(c)));
  const differ = got.filter((g, i) => ref[i].platform_code !== g.id || ref[i].t_start !== g.start || +ref[i].found_a_120 !== +g.seen || +ref[i].found_b_120_transit !== +g.app).map((g) => g.id);
  const largestKm = Math.max(...got.map((g, i) => { const [x, y] = integrateDrift(prepareCase(test[i])); return Math.hypot(g.dx - x, g.dy - y); }));
  return { seen: got.filter((g) => g.seen).length, app: got.filter((g) => g.app).length, n: got.length, differ, largestKm };
}

const DRAWS = 4000;
const SEED = 2022;
const round = (v: number, d = 4): number => +v.toFixed(d);
const share = (found: number, of: number): { found: number; percent: number } => ({ found, percent: round((100 * found) / of) });
const BANDS = [['Under 10 km', 0, 10], ['10 to 20 km', 10, 20], ['20 to 40 km', 20, 40], ['40 km and over', 40, Infinity]] as const;

/** The gain in points with its 95% range. Whole buoys are drawn with replacement, all drifts of a buoy together. */
export function gainRange(all: readonly Scored[]): [number, number] {
  const by = new Map<string, [number, number]>();
  for (const s of all) { const b = by.get(s.id) ?? [0, 0]; b[0]++; b[1] += +s.app - +s.seen; by.set(s.id, b); }
  const [buoys, rand] = [[...by.values()], mulberry32(SEED)];
  const gains = Array.from({ length: DRAWS }, () => {
    let [n, d] = [0, 0];
    for (let i = 0; i < buoys.length; i++) { const b = buoys[Math.floor(rand() * buoys.length)]; n += b[0]; d += b[1]; }
    return (100 * d) / n;
  }).sort((a, b) => a - b);
  const at = (q: number): number => { const k = q * (DRAWS - 1); const i = Math.floor(k); return gains[i] + (k - i) * ((gains[i + 1] ?? gains[i]) - gains[i]); };
  return [at(0.025), at(0.975)];
}

/** Everything that result.json says, except when and with which code it was made. */
export function summary(all: readonly Scored[], dropped: readonly Place[], sha: string) {
  const n = all.length;
  const count = (f: (s: Scored) => boolean): number => all.filter(f).length;
  const [seen, app] = [count((s) => s.seen), count((s) => s.app)];
  const [from, to] = gainRange(all);
  const ran = all.filter((s) => !s.refused);
  const extra = dropped.filter(foundLastSeen).length;
  const whole = n + dropped.length;
  return {
    sha256_currents_unpacked: sha,
    settings: { tank_km: TANK_KM, sight_km: SIGHT_KM, spacing_km: SPACING_KM, hours: 24, current_factor: LOCKED.alphaC, steps: LOCKED.nSteps },
    cases: n, buoys: new Set(all.map((s) => s.id)).size,
    last_seen: share(seen, n), app: share(app, n),
    both: count((s) => s.seen && s.app), only_app: count((s) => s.app && !s.seen), only_last_seen: count((s) => s.seen && !s.app), neither: count((s) => !s.seen && !s.app),
    gain: { points: round((100 * (app - seen)) / n), from: round(from), to: round(to), draws: DRAWS, seed: SEED, how: 'whole buoys drawn with replacement, all drifts of a buoy together, 2.5th and 97.5th percentile' },
    median_miss_km: { stayed: round(median(ran.map((s) => s.stayKm))), app: round(median(ran.map((s) => s.missKm))) },
    by_true_drift: BANDS.map(([name, a, b]) => { const of = ran.filter((s) => s.stayKm >= a && s.stayKm < b); return { name, cases: of.length, last_seen: of.filter((s) => s.seen).length, app: of.filter((s) => s.app).length }; }),
    refused: all.flatMap((s, index) => (s.refused ? [{ index, buoy: s.id, start: s.start, why: s.refused }] : [])),
    hardest: { dropped: dropped.length, last_seen_finds_of_them: extra, cases: whole, last_seen: share(seen + extra, whole), app: share(app, whole), points: round((100 * (app - seen - extra)) / whole) },
  };
}

function main(only: boolean): void {
  const gap = truthGap();
  console.log(`True positions of 2022 against the simple formula: middle ${gap.median.toFixed(3)} km, largest ${gap.largest.toFixed(3)} km (${gap.largestPct.toFixed(2)}% of that drift).`);
  if (!(gap.median <= 0.3)) throw new Error('STOP: something in cases.csv is read wrongly.');
  const c = check173();
  console.log(`The ${c.n} of 2026 through this script: ${c.seen} where last seen, ${c.app} by the app. Different from the reference: ${c.differ.length ? c.differ.join(', ') : 'none'}. Predictions moved by at most ${c.largestKm.toExponential(1)} km.`);
  if (c.n !== 173 || c.seen !== 55 || c.app !== 79 || c.differ.length) throw new Error('STOP: the 173 do not come out as they should. 2022 is not run.');
  if (only) return;

  const git = (...a: string[]): string => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).trim();
  const loose = git('status', '--porcelain', '--', 'src', 'scripts/big_test_2022.ts', ...['currents.i8.gz', 'cases.csv', 'dropped_cases.csv', 'README.md'].map((f) => DIR + f));
  if (loose) throw new Error(`STOP: commit the code and the inputs before the run.\n${loose}`);
  const from = performance.now();
  const all = read2022().map(score);
  const result = { commit: git('rev-parse', 'HEAD'), date: new Date().toISOString(), ...summary(all, dropped2022(), sha256(currents2022())) };
  writeFileSync(new URL(`${DIR}result.json`, ROOT), JSON.stringify(result, null, 1) + '\n');
  const f = (v: number): string => (Number.isFinite(v) ? v.toFixed(4) : '');
  writeFileSync(new URL(`${DIR}cases_result.csv`, ROOT), ['index,buoy_id,start_utc,pred_dx_km,pred_dy_km,miss_km,found_last_seen,found_app', ...all.map((s, i) => [i, s.id, s.start, f(s.dx), f(s.dy), f(s.missKm), +s.seen, +s.app].join())].join('\n') + '\n');
  console.log(JSON.stringify(result, null, 1));
  console.log(`${all.length} drifts in ${((performance.now() - from) / 1000).toFixed(1)} s.`);
}
if (process.argv[1]?.endsWith('big_test_2022.ts')) {
  try { main(process.argv[2] === 'check'); } catch (e) { console.error((e as Error).message); process.exitCode = 1; }
}
