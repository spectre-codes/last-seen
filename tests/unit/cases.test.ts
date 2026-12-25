import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { BuoyCase } from '../../src/model/drift.ts';
import { BIG, checked } from '../../src/proof/big.ts';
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

  it('reads the line on the opening screen from the result file of the big test', () => {
    const all = read<Record<string, { cases: number; found_a: number; found_b: number }>>('data/big-test/RESULTS.json')['surface / EVERYTHING (locked model only)'];
    expect([BIG.drifts, BIG.seen, BIG.app]).toEqual([all.cases, all.found_a, all.found_b]);
    expect(checked()).toBe('Checked on 23,338 real drifts from 2022. Found 45.7%. Searching where it was last seen: 31.0%.');
  });
});
