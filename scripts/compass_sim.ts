// Two questions about the search tool, answered on the 173 test buoys. Writes src/data/compass.json.
//   node scripts/compass_sim.ts
// 1. Steer the pattern by compass (it moves with the water, as the target does) or by fixed GPS points?
//    Assumed: a 15 km/h boat that sets off so that it reaches the predicted point at the end of the 24 hours; from then on
//    target and boat drift alike, at the buoy's own mean velocity over its 24 hours. On the way out the boat goes by GPS.
// 2. The tool says which share of the model's runs a search covers. How often was the buoy really found?
import { readFileSync, writeFileSync } from 'node:fs';
import { integrateDrift, prepareCase, type BuoyCase } from '../src/model/drift.ts';
import { latlonToXyKm } from '../src/model/geo.ts';
import { SIGHT_KM, TANK_KM, closestApproach, expandingSquareTrack, transitAdjustedTrack, type Pt } from '../src/model/track.ts';
import { Runs } from '../src/search/drifting.ts';
import { leeway } from '../src/search/leeway.ts';
import { prepareSea } from '../src/search/sea.ts';

const SPEED = 15;
const { test } = JSON.parse(readFileSync(new URL('../data/real_buoy_dataset_2026.json', import.meta.url), 'utf8')) as { test: BuoyCase[] };
let [still, compass, gps, expected] = [0, 0, 0, 0];
const bands = [[0, 0.25], [0.25, 0.5], [0.5, 0.75], [0.75, 1.01]].map(([from, to]) => ({ from, to: Math.min(1, to), buoys: 0, expected: 0, found: 0 }));
for (const c of test) {
  const at = integrateDrift(prepareCase(c));
  const truth = latlonToXyKm(c.lat_true, c.lon_true, c.lat0, c.lon0);
  const [u, v] = [truth[0] / c.dt_fcst_h, truth[1] / c.dt_fcst_h];
  const track = transitAdjustedTrack([0, 0], expandingSquareTrack(...at, TANK_KM), TANK_KM);
  const leg = Math.hypot(...at);
  if (closestApproach(...truth, track).dist <= SIGHT_KM) still++;
  // Seen from the target: where the boat is at each moment, minus where the target is.
  const seenBy = (carried: boolean): boolean => {
    const rel: Pt[] = [];
    let km = 0;
    track.forEach((p, i) => {
      const L = i ? Math.hypot(p[0] - track[i - 1][0], p[1] - track[i - 1][1]) : 0;
      const n = i ? Math.max(1, Math.ceil(L)) : 1;
      for (let k = i ? 1 : 0; k <= (i ? n : 0); k++) {
        const f = i ? k / n : 1;
        const q: Pt = i ? [track[i - 1][0] + (p[0] - track[i - 1][0]) * f, track[i - 1][1] + (p[1] - track[i - 1][1]) * f] : p;
        const h = (km + L * f - leg) / SPEED; // hours after the 24
        const moved = carried ? Math.max(0, h) : 0;
        rel.push([q[0] + u * moved - (truth[0] + u * h), q[1] + v * moved - (truth[1] + v * h)]);
      }
      km += L;
    });
    return closestApproach(0, 0, rel).dist <= SIGHT_KM;
  };
  if (seenBy(true)) compass++;
  if (seenBy(false)) gps++;

  const sea = prepareSea({ fetched: '', lat: c.lat0, lon: c.lon0, hours_utc: c.hours_utc, marine_stencil: c.marine_stencil, nulls: [], wind: c.wind!, waves: { height_m: [], dir_deg: [], period_s: [] } }, Date.parse(c.t_start));
  const runs = new Runs(sea, leeway('buoy'), 24, 4000, 5);
  let hit = 0;
  for (let i = 0; i < runs.n; i++) if (closestApproach(...runs.place(i, c.dt_fcst_h), track).dist <= SIGHT_KM) hit++;
  const share = hit / runs.n;
  expected += share;
  const b = bands.find((x) => share >= x.from && share < (x.to === 1 ? 2 : x.to))!;
  b.buoys++; b.expected += share; if (closestApproach(...truth, track).dist <= SIGHT_KM) b.found++;
}
const out = { buoys: test.length, speedKmh: SPEED, tankKm: TANK_KM, still, compass, gps, expected: +expected.toFixed(1), bands: bands.map((b) => ({ ...b, expected: +b.expected.toFixed(1) })) };
writeFileSync(new URL('../src/data/compass.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
console.log(JSON.stringify(out, null, 1));
