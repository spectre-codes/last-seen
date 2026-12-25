// The 173 tested buoys, all drawn from one shared start, and what each of the two searches finds. Both searches are run
// again here, in the browser; nothing on the screen is typed in by hand.
import rows from '../data/proof.json';
import { haversineKm, latlonToXyKm } from '../model/geo.ts';
import { SIGHT_KM, TANK_KM, expandingSquareTrack, firstWithin, transitAdjustedTrack, type Pt } from '../model/track.ts';

export interface Light {
  id: string; basin: string; start: string; hours: number;
  /** Where it ended, km east and north of its own start, at its true distance and bearing. */
  at: Pt;
  /** How far it drifted, how far the model expected, and how far off the model was, km. */
  km: number; expected: number; miss: number;
  /** Km of diesel burnt when each search came within sight of it: round the last seen point, and the app's. Null: never. */
  reach: readonly [number | null, number | null];
}
/** 0: the search round the last seen point. 1: the app's. */
export type Search = 0 | 1;

/** Distance and bearing on the round Earth, laid flat. */
function polar(a: readonly number[], b: readonly number[]): Pt {
  const r = Math.PI / 180;
  const [p, q, d] = [a[0] * r, b[0] * r, (b[1] - a[1]) * r];
  const t = Math.atan2(Math.sin(d) * Math.cos(q), Math.cos(p) * Math.sin(q) - Math.sin(p) * Math.cos(q) * Math.cos(d));
  const km = haversineKm(a[0], a[1], b[0], b[1]);
  return [km * Math.sin(t), km * Math.cos(t)];
}

const round = expandingSquareTrack(0, 0, TANK_KM);

export const LIGHTS: readonly Light[] = rows.map((r) => {
  const chart = (p: readonly number[]): Pt => latlonToXyKm(p[0], p[1], r.from[0], r.from[1]);
  const truth = chart(r.to);
  // Travel to where the model says first, then a widening square there, all from one tank.
  const plan = transitAdjustedTrack([0, 0], expandingSquareTrack(...chart(r.app), TANK_KM), TANK_KM);
  return { id: r.id, basin: r.basin, start: r.start, hours: r.hours, at: polar(r.from, r.to),
    // Worked out from the positions: the stored distance is already rounded, and rounding twice can be off by 0.1.
    km: haversineKm(r.from[0], r.from[1], r.to[0], r.to[1]), expected: r.expected, miss: r.miss, reach: [firstWithin(...truth, round), firstWithin(...truth, plan)] };
});

export const found = (s: Search, of: readonly Light[] = LIGHTS): Light[] => of.filter((l) => l.reach[s] !== null);
export const farthest = (of: readonly Light[]): number => Math.max(...of.map((l) => l.km));

export interface Row { name: string; from: number; to: number; all: number; found: readonly [number, number] }
const BANDS = [['Under 10 km', 0, 10], ['10 to 20 km', 10, 20], ['Over 20 km', 20, Infinity]] as const;
/** The buoys in three groups, by how far they really drifted or by how far the model expected. */
export const table = (by: 'km' | 'expected'): Row[] => [...BANDS, ['All', 0, Infinity] as const].map(([name, from, to]) => {
  const of = LIGHTS.filter((l) => l[by] >= from && l[by] < to);
  return { name, from, to, all: of.length, found: [found(0, of).length, found(1, of).length] };
});

/** The one quiet line under the first button. */
export const checked = (): string => `Checked on ${LIGHTS.length} real drifts from 2026. Found ${found(1).length}. Searching where it was last seen: ${found(0).length}.`;

export { SIGHT_KM, TANK_KM };
