// Scores one buoy the same way as reference/evaluate_last_seen.py.
import { haversineKm, latlonToXyKm, xyKmToLatlon } from './geo.ts';
import { integrateDrift, prepareCase, type BuoyCase } from './drift.ts';
import { SIGHT_KM, TANK_KM, closestApproach, expandingSquareTrack, transitAdjustedTrack } from './track.ts';

export interface BuoyResult {
  id: string;
  latPred: number;
  lonPred: number;
  driftKm: number;
  missKm: number;
  /** (a) expanding square from the last seen point. */
  foundA: boolean;
  /** (b) expanding square from the predicted point, travel not paid. Only used to check the port. */
  foundBNoTravel: boolean;
  /** (b) as the app runs it: travel from the last seen point comes out of the same tank. */
  foundB: boolean;
}

export function evaluateBuoy(c: BuoyCase, tankKm: number = TANK_KM): BuoyResult {
  const [xp, yp] = integrateDrift(prepareCase(c));
  const [latPred, lonPred] = xyKmToLatlon(xp, yp, c.lat0, c.lon0);
  // The truth is only read from here on, to score the prediction.
  const [xt, yt] = latlonToXyKm(c.lat_true, c.lon_true, c.lat0, c.lon0);
  const seen = (track: ReturnType<typeof expandingSquareTrack>): boolean => closestApproach(xt, yt, track).dist <= SIGHT_KM;
  const b = expandingSquareTrack(xp, yp, tankKm);
  return {
    id: c.platform_code,
    latPred,
    lonPred,
    driftKm: haversineKm(c.lat0, c.lon0, c.lat_true, c.lon_true),
    missKm: haversineKm(latPred, lonPred, c.lat_true, c.lon_true),
    foundA: seen(expandingSquareTrack(0, 0, tankKm)),
    foundBNoTravel: seen(b),
    foundB: seen(transitAdjustedTrack([0, 0], b, tankKm)),
  };
}

export const DRIFT_BINS: readonly [string, number, number][] = [
  ['0 to 10 km', 0, 10],
  ['10 to 20 km', 10, 20],
  ['20 to 40 km', 20, 40],
  ['over 40 km', 40, Infinity],
];

export function median(v: number[]): number {
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
