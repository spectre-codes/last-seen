import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LIGHTS, farthest, found, table } from '../../src/proof/field.ts';

const [head, ...lines] = readFileSync(new URL('../../data/last_seen_test_buoys.csv', import.meta.url), 'utf8').trim().split(/\r?\n/).map((l) => l.split(','));
const rows = lines.map((l) => Object.fromEntries(head.map((h, i) => [h, l[i]])));

describe('the proof scene', () => {
  it('shows all 173 buoys of the test table, each found or missed exactly as in the evaluation', () => {
    expect(LIGHTS).toHaveLength(173);
    LIGHTS.forEach((l, i) => {
      const r = rows[i];
      expect([l.id, l.reach[0] !== null, l.reach[1] !== null]).toEqual([r.platform_code, r.found_a_120 === '1', r.found_b_120_transit === '1']);
      expect(Math.hypot(...l.at)).toBeCloseTo(+r.true_disp_km, 1);
    });
  });

  it('has the numbers of the brief, by real drift', () => {
    expect(table('km').map((r) => [r.all, ...r.found])).toEqual([[48, 46, 24], [55, 9, 29], [70, 0, 26], [173, 55, 79]]);
  });

  it('has the numbers of the brief, by the drift the model expected', () => {
    expect(table('expected').slice(0, 3).map((r) => [r.all, ...r.found])).toEqual([[25, 16, 14], [67, 26, 36], [81, 13, 29]]);
  });

  it('farthest finds: 15.5 km and 77.4 km; three buoys lie more than 100 km out and nobody finds them', () => {
    expect(farthest(found(0))).toBeCloseTo(15.5, 1);
    expect(farthest(found(1))).toBeCloseTo(77.4, 1);
    const out = LIGHTS.filter((l) => l.km > 100);
    expect(out.map((l) => Math.round(l.km)).sort()).toEqual([112, 154, 172]);
    for (const l of out) expect(l.reach).toEqual([null, null]);
  });
});
