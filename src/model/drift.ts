// Port of the drift model in reference/evaluate_last_seen.py. Units: km, hours, km/h.
import { latlonToXyKm } from './geo.ts';

export interface StencilSeries { lat: number; lon: number; vel_kmh: number[]; dir_deg: number[] }

/** One buoy as stored in data/real_buoy_dataset_2026.json. */
export interface BuoyCase {
  platform_code: string;
  day: string;
  basin: string;
  t_start: string;
  t_end: string;
  lat0: number;
  lon0: number;
  lat_true: number;
  lon_true: number;
  dt_fcst_h: number;
  hours_utc: string[];
  marine_stencil: Record<string, StencilSeries>;
  coastal_stencil_nulls: string[];
  wind?: { speed_ms: number[]; dir_deg: number[] };
}

/** What the drift model may see. It has no field for the true end position. */
export type DriftInput = Pick<BuoyCase, 'lat0' | 'lon0' | 't_start' | 't_end' | 'hours_utc' | 'marine_stencil'>;

export type StencilTag = 'C' | 'N' | 'S' | 'E' | 'W';
export interface Node { x: number; y: number; u: Float64Array; v: Float64Array }
export interface PreparedCase {
  lat0: number;
  lon0: number;
  tStartH: number;
  tEndH: number;
  nodes: Partial<Record<StencilTag, Node>> & { C: Node };
}

/** Locked settings: tuned on 55 other buoys (Jan to May 2026), never on the 173. */
export const LOCKED = {
  alphaC: 1.15,
  nSteps: 48,
  sigmaSpeed: 0.4061,
  sigmaDeg: 20,
  sigmaEddyKmh: 0.2864,
  sigmaRwKmSqrtH: 0.25,
  cloudSteps: 24,
} as const;

export function prepareCase(c: DriftInput): PreparedCase {
  const h0 = Date.parse(c.hours_utc[0] + ':00Z');
  const hours = (iso: string): number => (Date.parse(iso) - h0) / 3_600_000;
  const nodes: Partial<Record<StencilTag, Node>> = {};
  for (const [tag, s] of Object.entries(c.marine_stencil)) {
    // ocean_current_direction is the direction the water goes TOWARDS (0 = N, 90 = E).
    const u = Float64Array.from(s.vel_kmh, (v, i) => v * Math.sin((s.dir_deg[i] * Math.PI) / 180));
    const v = Float64Array.from(s.vel_kmh, (w, i) => w * Math.cos((s.dir_deg[i] * Math.PI) / 180));
    const [x, y] = latlonToXyKm(s.lat, s.lon, c.lat0, c.lon0);
    nodes[tag as StencilTag] = { x, y, u, v };
  }
  if (!nodes.C) throw new Error('No current data at the last seen point');
  return { lat0: c.lat0, lon0: c.lon0, tStartH: hours(c.t_start), tEndH: hours(c.t_end), nodes: { ...nodes, C: nodes.C } };
}

export function interpTime(a: ArrayLike<number>, tH: number): number {
  const n = a.length;
  if (tH <= 0) return a[0];
  if (tH >= n - 1) return a[n - 1];
  const i = Math.floor(tH);
  const f = tH - i;
  return a[i] * (1 - f) + a[i + 1] * f;
}

/** Current (u east, v north) in km/h at a point, from the centre plus N/S/E/W stencil. */
export function sampleCurrentUv(p: PreparedCase, x: number, y: number, tH: number, spatial = true): [number, number] {
  const { C, N, S, E, W } = p.nodes;
  const uc = interpTime(C.u, tH);
  const vc = interpTime(C.v, tH);
  if (!spatial) return [uc, vc];
  let u = uc;
  let v = vc;
  const ew = x >= 0 ? E : W;
  if (ew && Math.abs(ew.x) > 1) {
    const f = Math.min(1, x / ew.x);
    u += f * (interpTime(ew.u, tH) - uc);
    v += f * (interpTime(ew.v, tH) - vc);
  }
  const ns = y >= 0 ? N : S;
  if (ns && Math.abs(ns.y) > 1) {
    const f = Math.min(1, y / ns.y);
    u += f * (interpTime(ns.u, tH) - uc);
    v += f * (interpTime(ns.v, tH) - vc);
  }
  return [u, v];
}

/** Deterministic RK2 midpoint drift from (0, 0). Returns every step, last entry is the prediction. */
export function driftPath(p: PreparedCase, alphaC: number = LOCKED.alphaC, nSteps: number = LOCKED.nSteps): [number, number][] {
  const dt = (p.tEndH - p.tStartH) / nSteps;
  const path: [number, number][] = [[0, 0]];
  let x = 0;
  let y = 0;
  for (let k = 0; k < nSteps; k++) {
    const t = p.tStartH + k * dt;
    const [u1, v1] = sampleCurrentUv(p, x, y, t);
    const [u2, v2] = sampleCurrentUv(p, x + 0.5 * dt * alphaC * u1, y + 0.5 * dt * alphaC * v1, t + 0.5 * dt);
    x += dt * alphaC * u2;
    y += dt * alphaC * v2;
    path.push([x, y]);
  }
  return path;
}

export function integrateDrift(p: PreparedCase, alphaC?: number, nSteps?: number): [number, number] {
  return driftPath(p, alphaC, nSteps).at(-1)!;
}
