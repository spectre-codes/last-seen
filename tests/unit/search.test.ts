import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { simulateCloudCpu } from '../../src/model/cloud.ts';
import { integrateDrift, prepareCase, type BuoyCase } from '../../src/model/drift.ts';
import { haversineKm, latlonToXyKm } from '../../src/model/geo.ts';
import { expandingSquareTrack } from '../../src/model/track.ts';
import { Runs, follow, middle } from '../../src/search/drifting.ts';
import { leeway } from '../../src/search/leeway.ts';
import { SEES, bearing, check, fullest, nothingThere, plan, runsFor, type Ask, type Plan } from '../../src/search/plan.ts';
import { prepareSea, type Sea, type SeaData } from '../../src/search/sea.ts';
import example from '../../src/data/example.json';
import { N } from '../../src/search/count.ts';
import { beside, crosses } from '../../src/search/room.ts';
import { REST, ToolTale } from '../../src/search/tale.ts';
import type { Pt } from '../../src/model/track.ts';

const cases = (JSON.parse(readFileSync(new URL('../../data/real_buoy_dataset_2026.json', import.meta.url), 'utf8')) as { test: BuoyCase[] }).test;
const seaOf = (c: BuoyCase): Sea => prepareSea({ fetched: '', lat: c.lat0, lon: c.lon0, hours_utc: c.hours_utc, marine_stencil: c.marine_stencil, nulls: [], wind: c.wind!, waves: { height_m: [], dir_deg: [], period_s: [] } }, Date.parse(c.t_start));

/** A made-up sea for checking the arithmetic: the same current and wind everywhere, all week. */
function even(kmh: number, towards: number, wind = 0, from = 0): Sea {
  const n = 170;
  const T0 = Date.parse('2026-06-01T00:00Z');
  const s = (lat: number, lon: number) => ({ lat, lon, vel_kmh: Array(n).fill(kmh), dir_deg: Array(n).fill(towards) });
  const d: SeaData = { fetched: '', lat: 10, lon: 60, hours_utc: Array.from({ length: n }, (_, i) => new Date(T0 + i * 3.6e6).toISOString().slice(0, 16)), marine_stencil: { C: s(10, 60), N: s(10.35, 60), S: s(9.65, 60), E: s(10, 60.355), W: s(10, 59.645) }, nulls: [], wind: { speed_ms: Array(n).fill(wind), dir_deg: Array(n).fill(from) }, waves: { height_m: [], dir_deg: [], period_s: [] } };
  return prepareSea(d, T0);
}
const T = Date.parse('2026-06-01T00:00Z');
const ask = (over: Partial<Ask> = {}): Ask => ({ lat: 10, lon: 60, seen: T, leave: T + 12 * 3.6e6, harbour: [10.5, 60], speedKmh: 15, litres: 200, litresPerHour: 8, reservePct: 20, what: 'buoy', sightKm: 2, ...over });
const good = (a: Ask, s: Sea, r = runsFor(a, s, 2000)): Plan => { const v = plan(a, s, r); if (!v.ok) throw new Error(v.why); return v.plan; };

describe('the drift in the search tool', () => {
  it('for a buoy it is the tested model, to the metre, on all 173', () => {
    let most = 0;
    for (const c of cases) {
      const s = seaOf(c);
      if (Math.abs(c.dt_fcst_h - 24) > 1e-9) continue;
      const p = follow(middle(s, leeway('buoy')), [0, 0], 0, 24).at(24);
      const q = integrateDrift(prepareCase(c));
      most = Math.max(most, Math.hypot(p[0] - q[0], p[1] - q[1]));
    }
    expect(most).toBeLessThan(0.001);
  });
  it('its runs are the tested runs', () => {
    const c = cases.find((k) => Math.abs(k.dt_fcst_h - 24) < 1e-9)!;
    const a = new Runs(seaOf(c), leeway('buoy'), 24, 500, 3).xy;
    const b = simulateCloudCpu(prepareCase(c), 500, 3, 24);
    let most = 0;
    for (let i = 0; i < a.length; i++) most = Math.max(most, Math.abs(a[i] - b[i]));
    expect(a.length).toBe(b.length);
    expect(most).toBeLessThan(0.001);
  });
  it('wind pushes the way it blows, by the published rate, half the runs to each side', () => {
    // 10 m/s from the north on still water. An open skiff goes 3.15% of that: 0.315 m/s = 1.134 km/h, to the south.
    const s = even(0, 0, 10, 0);
    const p = follow(middle(s, leeway('skiff')), [0, 0], 0, 10).at(10);
    expect(p[0]).toBeCloseTo(0, 6);
    expect(p[1]).toBeCloseTo(-11.34, 2);
    const r = new Runs(s, leeway('skiff'), 10, 8000, 1);
    let [east, south] = [0, 0];
    const side = [0, 0];
    for (let i = 0; i < r.n; i++) { const [x, y] = r.place(i, 10); east += x; south -= y; side[i % 2] += x; }
    expect(Math.abs(east / r.n)).toBeLessThan(0.15);
    expect(south / r.n).toBeCloseTo(11.34, 0);
    // 1.29% crosswind: 4.64 km in 10 hours. Looking down the wind to the south, right is west.
    expect(side[1] / (r.n / 2)).toBeCloseTo(-4.64, 0);
    expect(side[0] / (r.n / 2)).toBeCloseTo(4.64, 0);
  });
});

describe('the plan', () => {
  it('goes where the drift will be when the boat gets there', () => {
    const s = even(2, 180); // 2 km/h to the south, away from the harbour
    const a = ask();
    const p = good(a, s);
    const away = 1.15 * 2 * p.arriveH;
    expect(p.start[1]).toBeCloseTo(-away, 1);
    expect(p.arriveH).toBeCloseTo(12 + p.outKm / 15, 2);
    expect(p.outDeg).toBeCloseTo(180, 1);
  });
  it('out, search and home fit into the tank and leave the reserve', () => {
    for (const what of ['buoy', 'skiff', 'person', 'fishing', 'swamped']) for (const litres of [150, 200, 400]) {
      const a = ask({ what, litres });
      const p = good(a, even(1.5, 70, 6, 210));
      expect(p.outKm + p.searchKm + p.homeKm).toBeLessThanOrEqual(p.rangeKm + 0.01);
      expect(p.outKm + p.searchKm + p.homeKm).toBeGreaterThan(p.rangeKm - 0.5);
      expect(p.litres).toBeLessThanOrEqual(litres * 0.8 + 0.01);
      expect(p.legs.reduce((t, l) => t + l.km, 0)).toBeCloseTo(p.searchKm, 0);
      expect(p.homeKm).toBeCloseTo(haversineKm(10.5, 60, ...p.endLatLon), 6);
    }
  });
  it('says no when the tank is too small, and how much it would take; that much is enough', () => {
    const s = even(1, 90);
    const v = plan(ask({ litres: 60 }), s, runsFor(ask({ litres: 60 }), s, 500));
    expect(v.ok).toBe(false);
    const need = +(v.ok ? '' : v.why).match(/need (\d+) litres/)![1];
    expect(need).toBeGreaterThan(60);
    expect(plan(ask({ litres: need }), s, runsFor(ask({ litres: need }), s, 500)).ok).toBe(true);
    expect(plan(ask({ litres: need - 2 }), s, runsFor(ask({ litres: need - 2 }), s, 500)).ok).toBe(false);
  });
  it('the legs are the tested square: north, east, south, west, growing by the width of the strip', () => {
    const p = good(ask({ sightKm: 1 }), even(0, 0));
    expect(p.legs.slice(0, 6).map((l) => l.trueDeg)).toEqual([0, 90, 180, 270, 0, 90]);
    expect(p.legs.slice(0, 6).map((l) => +l.km.toFixed(6))).toEqual([2, 2, 4, 4, 6, 6]);
    expect(p.legs[0].minutes).toBeCloseTo(8, 6); // 2 km at 15 km/h
  });
  it('steered by compass the square keeps its shape round a target in the same water', () => {
    const s = even(3, 45);
    const p = good(ask(), s);
    const mid = follow(middle(s, leeway('buoy')), [0, 0], 0, 60);
    const square = expandingSquareTrack(0, 0, p.searchKm, 4);
    const [h, x, y] = p.boat.at(-1)!;
    const [mx, my] = mid.at(h);
    expect(Math.hypot(x - mx - square.at(-1)![0], y - my - square.at(-1)![1])).toBeLessThan(0.05);
  });
  it('after a search that found nothing, the runs in sight count less and the next search goes elsewhere', () => {
    const s = even(1, 90);
    const a = ask({ litres: 130 });
    const r = runsFor(a, s, 6000);
    const first = good(a, s, r);
    const before = r.share(first.hit);
    nothingThere(r, first);
    expect(r.share(first.hit)).toBeCloseTo((before * (1 - SEES)) / (1 - before * SEES), 5);
    const v = plan(a, s, r, true);
    if (!v.ok) throw new Error(v.why);
    expect(Math.hypot(v.plan.start[0] - first.start[0], v.plan.start[1] - first.start[1])).toBeGreaterThan(1.5);
    expect(v.plan.share).toBeGreaterThan(r.share(first.hit));
  });
  it('the fullest place is found again', () => {
    const s = even(0, 0);
    const r = new Runs(s, leeway('buoy'), 24, 4000, 1);
    const [x, y] = fullest(r, 24, 4);
    expect(Math.hypot(x, y)).toBeLessThan(1.6);
  });
  it('refuses what it cannot answer', () => {
    expect(check(ask({ leave: T - 1 }))).toContain('before it was last seen');
    expect(check(ask({ leave: T + 80 * 3.6e6 }))).toContain('72 hours');
    expect(check(ask({ lat: 80 }))).toContain('70°');
    expect(check(ask({ speedKmh: NaN }))).toContain('speed');
    expect(check(ask())).toBeNull();
  });
  it('bearings', () => {
    expect(bearing([0, 0], [0, 1])).toBeCloseTo(90, 6);
    expect(bearing([10, 60], [9, 60])).toBeCloseTo(180, 6);
    expect(latlonToXyKm(10.5, 60, 10, 60)[1]).toBeGreaterThan(55);
  });
});

describe('the picture of the search', () => {
  class Bare extends ToolTale {
    show(): void {}
    protected paint(): void {}
    at([x, y]: Pt): number { const { x: mx, y: my, half } = this.counted; const c = (v: number, m: number): number => Math.floor((((v - m) / half) * 0.5 + 0.5) * N); return this.count[c(y, my) * N + c(x, mx)]; }
    to(t: number): void { while (this.t < t) this.step(1 / 30); }
  }
  const land = readFileSync(new URL('../../public/land.bin', import.meta.url));
  const tale = (): Bare => new Bare({ aspect: 1.7, toScreen: () => null }, new Uint8Array(land).buffer);
  it('shows every run before the route is drawn, brightest where the search starts, and less light afterwards', () => {
    const t = tale();
    const s = prepareSea(example.sea as SeaData, example.ask.seen);
    expect(t.solve([example.ask as unknown as Ask], s)).toBeNull();
    const { start, share } = t.now!.plan;
    t.to(t.fullAt);
    const before = t.at(start);
    expect(before).toBeGreaterThan(0.9);
    expect(Math.hypot(t.left[0] - start[0], t.left[1] - start[1])).toBeLessThan(3);
    const sum = (): number => t.count.reduce((a, b) => a + b, 0) * t.counted.half ** 2;
    const all = sum();
    t.to(REST);
    expect(t.at(start)).toBeLessThan(0.35);
    // The light that is left is the share of the runs that is left, drawn on a scale of 0.7.
    expect((sum() * 0.7) / all).toBeCloseTo(1 - SEES * share, 1);
    // The skip button leads to the same picture.
    const q = tale();
    q.solve([example.ask as unknown as Ask], s);
    q.skip();
    q.step(1 / 30);
    expect(q.at(start)).toBeCloseTo(t.at(start), 6);
    expect(Math.hypot(q.left[0] - t.left[0], q.left[1] - t.left[1])).toBeLessThan(1e-6);
  });
  it('finds room for a label beside its place, off the lines and the other words', () => {
    const [w, h] = [120, 40];
    const line = [{ x: 300, y: 0 }, { x: 300, y: 600 }];
    const words = [[310, 200, 500, 400]] as const;
    const [x, y] = beside({ x: 290, y: 300 }, [w, h], [800, 600], words, [line]);
    expect(x + w).toBeLessThan(300);
    expect(y).toBeGreaterThan(0);
    expect(crosses(line[0], line[1], [x, y, x + w, y + h])).toBe(false);
    expect(crosses({ x: 0, y: 0 }, { x: 100, y: 100 }, [40, 40, 60, 60])).toBe(true);
    expect(crosses({ x: 0, y: 0 }, { x: 100, y: 100 }, [60, 0, 90, 30])).toBe(false);
  });
});
