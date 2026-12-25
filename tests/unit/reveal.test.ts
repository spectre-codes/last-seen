import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { prepareCase, type BuoyCase } from '../../src/model/drift.ts';
import { gaussian, mulberry32, simulateCloudCpu } from '../../src/model/cloud.ts';
import { contains, densestRegion, polygonArea } from '../../src/model/region.ts';
import { SIGHT_KM, closestApproach, firstWithin, smoothDrawn, type Pt } from '../../src/model/track.ts';
import { solve } from '../../src/story/answer.ts';
import { DISSOLVE_S, Reveal } from '../../src/story/reveal.ts';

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

describe('how the answer is told', () => {
  const TANK = 120;
  const tell = (id: string) => new Reveal(all.find((x) => x.id === id)!.a, TANK);

  it('the lamp stays where it is until the world round it has changed, then drifts for exactly 24 hours', () => {
    const r = tell('7810887');
    for (let t = 0; t <= DISSOLVE_S; t += 0.05) expect(r.beat(t)).toMatchObject({ hour: 0, light: 1, glow: 0, marker: 0 });
    expect(r.beat(DISSOLVE_S).open).toBe(1);
    expect(r.beat(r.at.grown + 0.01).hour).toBeCloseTo(24, 6);
    let last = 0;
    for (let t = 0; t < r.at.app; t += 1 / 30) { const { hour } = r.beat(t); expect(hour).toBeGreaterThanOrEqual(last - 1e-9); last = hour; }
  });

  it('says the distance of the model while it counts, and never the real one', () => {
    for (const id of ['7810887', '5501724', '7810646']) {
      const { a } = all.find((x) => x.id === id)!;
      const r = tell(id);
      expect(r.beat(r.at.grown).caption).toBe(`24 hours. The model says ${a.legKm.toFixed(0)} km.`);
      const words = new Set<string>();
      for (let t = 0; t < r.at.dive; t += 0.05) words.add(r.beat(t).caption);
      for (const w of words) expect(w).not.toContain(a.driftKm.toFixed(1));
    }
  });

  it('found: stops where the strip reaches the real position, says so, then shows the place', () => {
    const r = tell('7810887');
    const { at } = r;
    const { a } = all.find((x) => x.id === '7810887')!;
    expect(at.marker).toBeGreaterThan(at.stop + 1);
    expect(r.beat(at.stop + 0.5)).toMatchObject({ app: 'found', marker: 0, caption: 'Found.' });
    expect(r.beat(at.dive).appKm).toBeCloseTo(a.app.reachKm!, 6);
    expect(r.beat(at.marker + 0.6)).toMatchObject({ marker: 1, caption: 'It was here.' });
  });

  it('not found: the North Atlantic boat spends the whole tank and the page says so', () => {
    const r = tell('7810646');
    expect(r.found).toBe(false);
    const b = r.beat(r.at.stop + 0.1);
    expect(b).toMatchObject({ app: 'dry', caption: 'The tank is empty.' });
    expect(b.appKm).toBeCloseTo(TANK, 6);
    expect(r.beat(r.at.marker + 0.6).caption).toBe('We did not find it. It was here.');
    for (let t = 0; t < r.at.dive + 5; t += 0.05) expect(r.beat(t).caption).not.toBe('Found.');
  });

  it('the app never moves backwards and never jumps', () => {
    for (const id of ['5501724', '7810887', '7810646']) {
      const r = tell(id);
      let last = 0;
      for (let t = 0; t < r.at.dive; t += 1 / 30) {
        const { appKm } = r.beat(t);
        expect(appKm - last).toBeGreaterThanOrEqual(-1e-9);
        expect(appKm - last).toBeLessThan(1);
        last = appKm;
      }
    }
  });
});

describe('what a hand draws', () => {
  it('is smoothed a little; squares and key presses are not touched', () => {
    const hard: Pt[] = [[0, 0], [4, 0], [4, 4], [0, 4]];
    expect(smoothDrawn(hard)).toEqual(hard);
    const shaky = Array.from({ length: 60 }, (_, i) => [i * 0.5, i % 2 ? 0.12 : -0.12, true] as const);
    const out = smoothDrawn(shaky);
    expect(out[0]).toEqual([shaky[0][0], shaky[0][1]]);
    expect(out.at(-1)).toEqual([shaky[59][0], shaky[59][1]]);
    // Close to what was drawn, so the route judged is the route meant.
    for (const [x, y] of out) expect(closestApproach(x, y, shaky.map(([a, b]): Pt => [a, b])).dist).toBeLessThan(0.25);
    const turn = (p: readonly Pt[]) => p.slice(1, -1).reduce((m, q, i) => { const a = Math.atan2(q[1] - p[i][1], q[0] - p[i][0]); const b = Math.atan2(p[i + 2][1] - q[1], p[i + 2][0] - q[0]); return Math.max(m, Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)))); }, 0);
    expect(turn(out.slice(4, -4))).toBeLessThan(turn(shaky.map(([a, b]): Pt => [a, b])) / 3);
  });
});
