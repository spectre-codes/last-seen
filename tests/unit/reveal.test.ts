import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { prepareCase, type BuoyCase } from '../../src/model/drift.ts';
import { gaussian, mulberry32, simulateCloudCpu } from '../../src/model/cloud.ts';
import { contains, densestRegion, polygonArea } from '../../src/model/region.ts';
import { SIGHT_KM, closestApproach, firstWithin, type Pt } from '../../src/model/track.ts';
import { solve } from '../../src/story/answer.ts';

const root = new URL('../../data/', import.meta.url);
const cases = (JSON.parse(readFileSync(new URL('real_buoy_dataset_2026.json', root), 'utf8')) as { test: BuoyCase[] }).test;
const all = cases.map((c) => ({ id: c.platform_code, a: solve(c, []) }));

describe('the line round half of the runs', () => {
  it('is the known ellipse for a plain bell curve', () => {
    const g = gaussian(mulberry32(3));
    const xy = Float32Array.from({ length: 120_000 }, (_, i) => g() * (i % 2 ? 12 : 25));
    const r = densestRegion(xy);
    // Half of a two-way bell curve lies within sqrt(2 ln 2) spreads.
    expect(r.areaKm2 / (Math.PI * 2 * Math.LN2 * 12 * 25)).toBeCloseTo(1, 1);
    expect(r.share).toBeCloseTo(0.5, 2);
  });

  it.each(['5501724', '7810887', '7810646'])('buoy %s: one patch, half of the runs, no circle that holds half is smaller', (id) => {
    const n = 40_000;
    const xy = simulateCloudCpu(prepareCase(cases.find((c) => c.platform_code === id)!), n, 5).subarray(24 * n * 2);
    const r = densestRegion(xy);
    console.log(`${id}: ${r.areaKm2.toFixed(0)} km2 holds ${(100 * r.share).toFixed(2)}% of the runs, ${r.patches} patch`);
    expect(r.patches).toBe(1);
    expect(Math.abs(r.share - 0.5)).toBeLessThan(0.005);
    expect(r.outline[0]).toEqual(r.outline.at(-1));
    let [cx, cy] = [0, 0];
    for (let i = 0; i < n; i++) if (contains(r.outline, xy[2 * i], xy[2 * i + 1])) { cx += xy[2 * i]; cy += xy[2 * i + 1]; }
    const half = Float64Array.from({ length: n }, (_, i) => Math.hypot(xy[2 * i] - cx / (n * r.share), xy[2 * i + 1] - cy / (n * r.share))).sort()[n / 2];
    expect(r.areaKm2).toBeLessThan(Math.PI * half ** 2 * 1.005);
  });

  it('measures areas', () => expect(polygonArea([[0, 0], [4, 0], [4, 3], [0, 3], [0, 0]])).toBe(12));
});

describe('where the search strip reaches the real position', () => {
  it('for all 173 buoys: it exists exactly when the app finds it, and lies 2 km away', () => {
    for (const { id, a } of all) {
      expect([id, a.app.reachKm !== null]).toEqual([id, a.app.found]);
      if (a.app.reachKm === null) continue;
      expect(a.app.reachKm).toBeLessThanOrEqual(a.app.atKm + 1e-9);
      // Cut the track there: the end is 2 km off, and nothing before it was closer.
      let left = a.app.reachKm;
      const cut: Pt[] = [a.plan[0]];
      for (let i = 1; i < a.plan.length && left > 0; i++) {
        const [p, q] = [a.plan[i - 1], a.plan[i]];
        const f = Math.min(1, left / Math.hypot(q[0] - p[0], q[1] - p[1]));
        cut.push([p[0] + f * (q[0] - p[0]), p[1] + f * (q[1] - p[1])]);
        left -= Math.hypot(q[0] - p[0], q[1] - p[1]);
      }
      if (a.app.reachKm > 0) expect(closestApproach(...a.truth, cut).dist).toBeCloseTo(SIGHT_KM, 6);
    }
    expect(all.filter(({ a }) => a.app.reachKm !== null)).toHaveLength(79);
  });

  it('knows the three stories', () => {
    const of = (id: string) => all.find((x) => x.id === id)!.a;
    expect(of('5501724').legKm).toBeCloseTo(76.1, 1);
    expect(of('5501724').app.reachKm).toBeCloseTo(89.2, 1);
    expect(of('7810887').app.reachKm).not.toBeNull();
    expect(of('7810646').app.reachKm).toBeNull();
  });

  it('counts a start inside the strip as km 0', () => expect(firstWithin(1, 0, [[0, 0], [9, 0]])).toBe(0));
});
