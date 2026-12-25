// The big test of 2022: made again from the committed inputs, and checked by a walk that uses none of the app's geometry.
import { readFileSync, readdirSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import result from '../../data/big-test-2022/result.json';
import { check173, currents2022, dropped2022, read2022, score, sha256, summary, truth, truthGap, type Drift, type Scored } from '../../scripts/big_test_2022.ts';
import { mulberry32 } from '../../src/model/cloud.ts';
import { TANK_KM, closestApproach, expandingSquareTrack, transitAdjustedTrack } from '../../src/model/track.ts';
import { bigSection, checked, verdict, type Big } from '../../src/proof/big.ts';

let drifts: Drift[];
let all: Scored[];
beforeAll(() => { drifts = read2022(); all = drifts.map(score); }, 60_000);

describe('the 2022 test', () => {
  it('comes out the same again from the committed inputs, every number', () => {
    const { commit, date, ...rest } = result;
    expect(commit).toMatch(/^[0-9a-f]{40}$/);
    expect(Date.parse(date)).toBeGreaterThan(0);
    expect(summary(all, dropped2022(), sha256(currents2022()))).toEqual(rest);
    expect(all).toHaveLength(23338);
  });

  it('and so does every single drift in cases_result.csv', () => {
    const rows = readFileSync(new URL('../../data/big-test-2022/cases_result.csv', import.meta.url), 'utf8').trim().split('\n').slice(1);
    expect(rows).toEqual(all.map((s, i) => [i, s.id, s.start, s.dx.toFixed(4), s.dy.toFixed(4), s.missKm.toFixed(4), +s.seen, +s.app].join()));
  });

  it('its parts add up', () => {
    const r = result;
    expect(r.both + r.only_app + r.only_last_seen + r.neither).toBe(r.cases);
    expect([r.both + r.only_last_seen, r.both + r.only_app]).toEqual([r.last_seen.found, r.app.found]);
    const sum = (k: 'cases' | 'last_seen' | 'app'): number => r.by_true_drift.reduce((n, b) => n + b[k], 0);
    expect([sum('cases') + r.refused.length, sum('last_seen'), sum('app')]).toEqual([r.cases, r.last_seen.found, r.app.found]);
  });

  it('the 173 of 2026 go through the same door and come out as before, and the truth is read rightly', () => {
    const { seen, app, n, differ } = check173();
    expect([n, seen, app, differ]).toEqual([173, 55, 79, []]);
    expect(truthGap().median).toBeLessThan(0.3);
  });

  it('200 drifts agree with a boat that walks its track in steps of 20 m', () => {
    /** Walks from the start to the centre, then 4 km north, 4 east, 8 south, 8 west, 12 north and so on, until the tank is empty. */
    const walk = (cx: number, cy: number, tx: number, ty: number): number => {
      let [x, y, left, best] = [0, 0, 120, Math.hypot(tx, ty)];
      const go = (dx: number, dy: number): void => {
        const whole = Math.hypot(dx, dy);
        const km = Math.min(whole, left);
        const [x0, y0, steps] = [x, y, Math.ceil(km / 0.02)];
        for (let i = 1; i <= steps; i++) {
          const f = Math.min(i * 0.02, km) / whole;
          [x, y] = [x0 + f * dx, y0 + f * dy];
          best = Math.min(best, Math.hypot(tx - x, ty - y));
        }
        left -= km;
      };
      if (cx || cy) go(cx, cy);
      for (let leg = 0; left > 1e-9; leg++) { const km = 4 * (1 + Math.floor(leg / 2)); go([0, km, 0, -km][leg % 4], [km, 0, -km, 0][leg % 4]); }
      return best;
    };
    const rand = mulberry32(200);
    const picked = new Set<number>();
    while (picked.size < 200) picked.add(Math.floor(rand() * drifts.length));
    let largest = 0;
    for (const i of picked) {
      const [t, s] = [truth(drifts[i]), all[i]];
      const round = expandingSquareTrack(0, 0, TANK_KM);
      const app = transitAdjustedTrack([0, 0], expandingSquareTrack(s.dx, s.dy, TANK_KM), TANK_KM);
      const [a, b] = [walk(0, 0, ...t), walk(s.dx, s.dy, ...t)];
      largest = Math.max(largest, Math.abs(a - closestApproach(...t, round).dist), Math.abs(b - closestApproach(...t, app).dist));
      expect([i, a <= 2, b <= 2]).toEqual([i, s.seen, s.app]);
    }
    console.log(`largest difference of the nearest distance: ${(largest * 1000).toFixed(2)} m`);
    expect(largest).toBeLessThan(0.01);
  });
});

describe('the line under the button on the first screen', () => {
  it('says what was agreed, and takes every number from result.json', () => {
    expect(checked()).toBe('Checked on 23,338 real drifts from 2022. Found 50.0%. Searching where it was last seen: 30.6%.');
    expect(checked({ ...result, cases: 1234, app: { found: 1, percent: 12.34 }, last_seen: { found: 2, percent: 56.78 } })).toBe('Checked on 1,234 real drifts from 2022. Found 12.3%. Searching where it was last seen: 56.8%.');
    expect([...new Set(drifts.map((d) => d.start.slice(0, 4)))]).toEqual(['2022']);
  });
});

describe('the section on the proof page', () => {
  const plain = (s: string): string => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const n = (v: number): string => v.toLocaleString('en-US');

  it('says what result.json says, and lights the better search in each row alike', () => {
    const [text, r] = [plain(bigSection()), result];
    for (const s of [`Then we tried ${n(r.cases)} drifts from 2022.`, `found ${n(r.last_seen.found)}, which is ${r.last_seen.percent.toFixed(1)}%`, `found ${n(r.app.found)}, which is ${r.app.percent.toFixed(1)}%`,
      `${r.gain.points.toFixed(1)} points (95% range ${r.gain.from.toFixed(1)} to ${r.gain.to.toFixed(1)})`, `${r.hardest.dropped} more drifts`, `it finds ${r.hardest.app.percent.toFixed(1)}%`]) expect(text).toContain(s);
    for (const b of r.by_true_drift) expect(bigSection()).toContain(`${b.name}</th><td>${n(b.cases)}</td><td${b.last_seen > b.app ? ' class="more"' : ''}>${n(b.last_seen)}</td><td${b.app > b.last_seen ? ' class="more"' : ''}>${n(b.app)}</td>`);
  });

  it('says bad news in its opening sentence', () => {
    const as = (points: number, from: number, to: number): Big => ({ ...result, gain: { ...result.gain, points, from, to } });
    expect(verdict(as(-3, -5, -1))).toMatch(/^Here the app does worse than searching where they were last seen\./);
    expect(verdict(as(1, -1, 3))).toMatch(/^Here the test cannot tell the two searches apart: the 95% range of the difference includes zero\./);
  });

  it('no page loads the inputs, and none reads the old big test', () => {
    const files = readdirSync(new URL('../../src/', import.meta.url), { recursive: true, encoding: 'utf8' }).filter((f) => /\.(ts|css)$/.test(f));
    const src = files.map((f) => readFileSync(new URL(`../../src/${f}`, import.meta.url), 'utf8')).join('\n');
    expect(src).not.toMatch(/data\/big-test\/|currents\.i8|cases_result|dropped_cases|big-test-2022\/cases/);
    expect(readdirSync(new URL('../../public/', import.meta.url), { recursive: true, encoding: 'utf8' }).filter((f) => /i8|\.csv/.test(f))).toEqual([]);
  });
});
