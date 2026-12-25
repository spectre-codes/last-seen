import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { BuoyCase } from '../../src/model/drift.ts';
import { BIG, bigLine } from '../../src/proof/big.ts';
import { checked } from '../../src/proof/field.ts';
import { rerun } from '../../src/proof/rerun.ts';

const read = <T>(f: string): T => JSON.parse(readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')) as T;
const cases = read<BuoyCase[]>('public/cases.json');

describe('what the page loads', () => {
  it('holds the 173 buoys exactly as the data set does', () => {
    const { test } = read<{ test: Record<string, unknown>[] }>('data/real_buoy_dataset_2026.json');
    expect(cases).toHaveLength(173);
    cases.forEach((c, i) => { for (const [k, v] of Object.entries(c)) expect(v).toEqual(test[i][k]); });
  });

  it('gives 55 and 79 when all 173 are run again from the currents', () => {
    const { n, seen, app, ms } = rerun(cases);
    expect([n, seen, app]).toEqual([173, 55, 79]);
    expect(ms).toBeGreaterThan(0);
  });

  it('says on the opening screen what the app itself was checked on', () => {
    expect(checked()).toBe('Checked on 173 real drifts from 2026. Found 79. Searching where it was last seen: 55.');
  });

  it('the points of the big test average to its own totals', () => {
    const [head, ...rows] = readFileSync(new URL('../../data/big-test/test_points.csv', import.meta.url), 'utf8').trim().split(/\r?\n/).map((l) => l.split(','));
    const share = (c: string): number => (100 * rows.reduce((n, r) => n + +r[head.indexOf(c)], 0)) / rows.length;
    const t = read<Record<string, { cases: number; found_a: number; found_b: number; found_n2: number }>>('data/big-test/RESULTS.json')['surface / TEST'];
    expect(rows).toHaveLength(t.cases);
    expect([share('found_last_seen'), share('found_app'), share('found_new')].map((v) => v.toFixed(6))).toEqual([t.found_a, t.found_b, t.found_n2].map((v) => v.toFixed(6)));
  });

  it('reads the big test from its result file', () => {
    const all = read<Record<string, { cases: number; found_a: number; found_b: number }>>('data/big-test/RESULTS.json')['surface / EVERYTHING (locked model only)'];
    expect([BIG.drifts, BIG.seen, BIG.app]).toEqual([all.cases, all.found_a, all.found_b]);
    expect(bigLine()).toBe('Checked on 23,338 real drifts from 2022. Found 45.7%. Searching where it was last seen: 31.0%.');
  });
});
