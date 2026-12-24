// Everything the reveal shows, computed here in the browser from the stored buoy case.
import { driftPath, prepareCase, type BuoyCase, type PreparedCase } from '../model/drift.ts';
import { haversineKm, latlonToXyKm, xyKmToLatlon } from '../model/geo.ts';
import { SIGHT_KM, TANK_KM, closestApproach, expandingSquareTrack, transitAdjustedTrack, type Pt } from '../model/track.ts';

export interface Answer {
  prepared: PreparedCase;
  /** The model's single best path, hour 0 to the end. */
  drift: Pt[];
  hours: number;
  predicted: Pt;
  /** The app's plan: travel first, then an expanding square, one tank in all. */
  plan: Pt[];
  /** NOAA fixes of the buoy from start to end. */
  fixes: Pt[];
  truth: Pt;
  driftKm: number;
  missKm: number;
  app: Verdict;
  aroundLastSeen: Verdict;
}

export interface Verdict { found: boolean; closestKm: number; atKm: number }

export function judge(track: readonly Pt[], truth: Pt): Verdict {
  if (track.length < 2) return { found: false, closestKm: Math.hypot(...truth), atKm: 0 };
  const c = closestApproach(truth[0], truth[1], track);
  return { found: c.dist <= SIGHT_KM, closestKm: c.dist, atKm: c.along };
}

export const lastSeenSquare = (): Pt[] => expandingSquareTrack(0, 0, TANK_KM);

export function solve(c: Omit<BuoyCase, 'wind'>, fixes: [string, number, number][]): Answer {
  const prepared = prepareCase(c);
  const drift = driftPath(prepared);
  const predicted = drift.at(-1)!;
  const plan = transitAdjustedTrack([0, 0], expandingSquareTrack(...predicted, TANK_KM), TANK_KM);
  // The true position is used from here on, only to score.
  const truth = latlonToXyKm(c.lat_true, c.lon_true, c.lat0, c.lon0);
  const [la, lo] = xyKmToLatlon(...predicted, c.lat0, c.lon0);
  return {
    prepared, drift, predicted, plan, truth, hours: c.dt_fcst_h,
    fixes: fixes.map(([, lat, lon]) => latlonToXyKm(lat, lon, c.lat0, c.lon0)),
    driftKm: haversineKm(c.lat0, c.lon0, c.lat_true, c.lon_true),
    missKm: haversineKm(la, lo, c.lat_true, c.lon_true),
    app: judge(plan, truth),
    aroundLastSeen: judge(lastSeenSquare(), truth),
  };
}
