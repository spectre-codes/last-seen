import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { haversineKm } from '../../src/model/geo.ts';
import type { BuoyCase } from '../../src/model/drift.ts';
import { DRIFT_BINS, evaluateBuoy, median } from '../../src/model/evaluate.ts';

const root = new URL('../../data/', import.meta.url);
const test173 = (JSON.parse(readFileSync(new URL('real_buoy_dataset_2026.json', root), 'utf8')) as { test: BuoyCase[] }).test;
const [head, ...lines] = readFileSync(new URL('last_seen_test_buoys.csv', root), 'utf8').trim().split(/\r?\n/);
const cols = head.split(',');
const csv = new Map(lines.map((l) => {
  const v = l.split(',');
  const row = Object.fromEntries(cols.map((c, i) => [c, v[i]]));
  return [row.platform_code, row] as const;
}));
const results = test173.map((c) => evaluateBuoy(c));
const count = (f: (r: (typeof results)[number]) => boolean): number => results.filter(f).length;

describe('TypeScript port against reference/evaluate_last_seen.py', () => {
  it('covers all 173 buoys', () => {
    expect(test173).toHaveLength(173);
    expect(csv.size).toBe(173);
  });

  it('puts every prediction within 0.05 km of the CSV', () => {
    const worst = Math.max(...results.map((r) => {
      const row = csv.get(r.id)!;
      return haversineKm(r.latPred, r.lonPred, +row.lat_pred, +row.lon_pred);
    }));
    console.log(`worst distance from the CSV prediction: ${(worst * 1000).toFixed(2)} m`);
    expect(worst).toBeLessThan(0.05);
  });

  it('matches found_a_120, found_b_120 and found_b_120_transit for every buoy', () => {
    for (const r of results) {
      const row = csv.get(r.id)!;
      expect([r.id, +r.foundA, +r.foundBNoTravel, +r.foundB])
        .toEqual([r.id, +row.found_a_120, +row.found_b_120, +row.found_b_120_transit]);
    }
    expect([count((r) => r.foundA), count((r) => r.foundBNoTravel), count((r) => r.foundB)]).toEqual([55, 79, 79]);
  });

  it('reproduces the medians and who was closer', () => {
    expect(median(results.map((r) => r.driftKm))).toBeCloseTo(15.57, 1);
    expect(median(results.map((r) => r.missKm))).toBeCloseTo(13.11, 1);
    expect(count((r) => r.missKm < r.driftKm)).toBe(108);
  });

  it('reproduces the tank table, travel paid', () => {
    const table = [60, 90, 120, 150, 200, 300].map((tank) => {
      const rs = test173.map((c) => evaluateBuoy(c, tank));
      return [tank, rs.filter((r) => r.foundA).length, rs.filter((r) => r.foundB).length];
    });
    expect(table).toEqual([[60, 34, 46], [90, 50, 61], [120, 55, 79], [150, 62, 90], [200, 85, 103], [300, 98, 118]]);
  });

  it('reproduces the table by true drift, travel included', () => {
    const table = DRIFT_BINS.map(([label, lo, hi]) => {
      const rs = results.filter((r) => r.driftKm >= lo && r.driftKm < hi);
      return [label, rs.length, rs.filter((r) => r.foundA).length, rs.filter((r) => r.foundB).length];
    });
    expect(table).toEqual([['0 to 10 km', 48, 46, 24], ['10 to 20 km', 55, 9, 29], ['20 to 40 km', 50, 0, 23], ['over 40 km', 20, 0, 3]]);
  });
});
