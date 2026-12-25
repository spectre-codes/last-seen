// "Can you beat the app?" on one real buoy. Three searches with the same tank, the same square and the same rule: round the
// visitor's point, round the last seen point, round the app's. Who finds the buoy is worked out here and nowhere else.
import { integrateDrift, prepareCase, type BuoyCase, type PreparedCase } from '../model/drift.ts';
import { haversineKm, latlonToXyKm } from '../model/geo.ts';
import { SIGHT_KM, TANK_KM, closestApproach, expandingSquareTrack, firstWithin, transitAdjustedTrack, type Pt } from '../model/track.ts';

export interface Try { centre: Pt; track: Pt[]; found: boolean; /** Km of diesel burnt when it came within sight, or null. */ after: number | null; closest: number }
export interface Round { case: BuoyCase; prepared: PreparedCase; truth: Pt; driftKm: number; app: Try; seen: Try }

/** The boat leaves the last seen point, pays the way to `centre` from its tank, and runs the widening square there with the rest. */
export function search(centre: Pt, truth: Pt): Try {
  const track = transitAdjustedTrack([0, 0], expandingSquareTrack(...centre, TANK_KM), TANK_KM);
  const { dist } = closestApproach(...truth, track);
  return { centre, track, found: dist <= SIGHT_KM, after: firstWithin(...truth, track), closest: dist };
}

export function round(c: BuoyCase): Round {
  const prepared = prepareCase(c);
  const truth = latlonToXyKm(c.lat_true, c.lon_true, c.lat0, c.lon0);
  return { case: c, prepared, truth, driftKm: haversineKm(c.lat0, c.lon0, c.lat_true, c.lon_true), app: search(integrateDrift(prepared), truth), seen: search([0, 0], truth) };
}

/** Draws the buoys one after another at random, each once before any comes again. Nobody chose which ones. */
export class Draw {
  private left: number[] = [];
  constructor(private readonly n: number, private readonly random: () => number = Math.random) {}
  next(): number {
    if (!this.left.length) this.left = Array.from({ length: this.n }, (_, i) => i);
    return this.left.splice(Math.floor(this.random() * this.left.length), 1)[0];
  }
}

export interface Score { of: number; you: number; seen: number; app: number }
export const add = (s: Score, you: Try, r: Round): Score => ({ of: s.of + 1, you: s.you + +you.found, seen: s.seen + +r.seen.found, app: s.app + +r.app.found });
export const tell = (s: Score): string => `You ${s.you}, last seen ${s.seen}, app ${s.app} of ${s.of}`;
