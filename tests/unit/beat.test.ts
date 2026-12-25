import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Draw, add, round, search, tell, type Score } from '../../src/beat/play.ts';
import type { BuoyCase } from '../../src/model/drift.ts';
import { closestApproach, expandingSquareTrack, polylineLength } from '../../src/model/track.ts';

const read = (f: string): string => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');
const cases = JSON.parse(read('public/cases.json')) as BuoyCase[];
const [head, ...lines] = read('data/last_seen_test_buoys.csv').trim().split(/\r?\n/);
const cols = head.split(',');
const csv = new Map(lines.map((l) => { const v = l.split(','); return [v[cols.indexOf('platform_code')], Object.fromEntries(cols.map((c, i) => [c, v[i]]))]; }));
const rounds = cases.map(round);

describe('Can you beat the app?', () => {
  it('a tap on the last seen point gives found_a_120, for all 173', () => {
    for (const r of rounds) expect([r.case.platform_code, +search([0, 0], r.truth).found]).toEqual([r.case.platform_code, +csv.get(r.case.platform_code)!.found_a_120]);
    expect(rounds.filter((r) => r.seen.found)).toHaveLength(55);
  });

  it('a tap on the point the app expects gives found_b_120_transit, for all 173', () => {
    for (const r of rounds) expect([r.case.platform_code, +search(r.app.centre, r.truth).found]).toEqual([r.case.platform_code, +csv.get(r.case.platform_code)!.found_b_120_transit]);
    expect(rounds.filter((r) => r.app.found)).toHaveLength(79);
  });

  it('pays the way there from the same 120 km', () => {
    const t = search([30, 40], [500, 500]);
    expect(polylineLength(t.track)).toBeCloseTo(120, 6);
    expect(t.track[1]).toEqual([30, 40]);
    // Farther than the tank reaches: the boat stops on the way.
    expect(search([300, 0], [500, 500]).track).toEqual([[0, 0], [120, 0]]);
    expect(search([0, 0], [500, 500]).track).toEqual(expandingSquareTrack(0, 0));
  });

  it('says found after so many km only when the square comes within 2 km', () => {
    for (const r of rounds) for (const t of [r.app, r.seen]) {
      expect(t.found).toBe(closestApproach(...r.truth, t.track).dist <= 2);
      expect(t.after !== null).toBe(t.found);
    }
  });

  it('draws every one of the 173 once before any comes again', () => {
    let s = 5;
    const d = new Draw(173, () => (s = (s * 16807) % 2147483647) / 2147483647);
    expect(new Set(Array.from({ length: 173 }, () => d.next())).size).toBe(173);
  });

  it('counts all three the same way', () => {
    let s: Score = { of: 0, you: 0, seen: 0, app: 0 };
    for (const r of rounds) s = add(s, search(r.truth, r.truth), r);
    // Tapping exactly on the buoy finds it wherever the tank reaches.
    expect(s).toEqual({ of: 173, you: rounds.filter((r) => Math.hypot(...r.truth) <= 122).length, seen: 55, app: 79 });
    expect(tell({ of: 5, you: 1, seen: 1, app: 2 })).toBe('You 1, last seen 1, app 2 of 5');
  });
});
