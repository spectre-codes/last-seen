// The working tool: where the missing one may be by now, and the way for one boat and one tank.
// This is what happens and when. How it is drawn is in tool.ts (live) and ../flat/scenes.ts (without WebGL).
import type { Pt } from '../model/track.ts';
import { latlonToXyKm } from '../model/geo.ts';
import { holding, type Eye, type Frame } from '../render/view.ts';
import { N, countRuns } from './count.ts';
import { clamp, lerp, smooth } from '../story/curves.ts';
import { crossesLand, landNear, readLand, type Ring } from './land.ts';
import { SEES, runsFor, nothingThere, plan, type Ask, type Plan } from './plan.ts';
import type { Runs } from './drifting.ts';
import type { Box } from './room.ts';
import type { Sea } from './sea.ts';

/** Seconds: the drift until the boat can be there, a moment for all of the glow, the way out, the pattern, the way home, then rest. */
export const DRIFT_S = 4.2;
const HOLD_S = 2.2;
export const ROUTE_S = DRIFT_S + HOLD_S;
const OUT_S = 1.8;
const PATTERN_S = 4.0;
const HOME_S = 0.7;
export const REST = ROUTE_S + OUT_S + PATTERN_S + HOME_S;
/** What is left after the search is drawn a little brighter than its share, or one would not see it beside the lines. */
const REST_LIGHT = 0.7;
export const RADIUS = 300; // km of coast to draw

/** One picture: how far each part of the way has come (0..1), where the boat is, and what is framed. */
export interface Scene { frame: Frame; out: number; pattern: number; home: number; boat: Pt; boatOn: boolean; glow: number }
export interface Search { ask: Ask; plan: Plan; land: boolean }

export abstract class ToolTale<E extends Eye = Eye> {
  t = 0;
  calm = false;
  /** Every search so far, the newest last. */
  done: Search[] = [];
  runs: Runs | null = null;
  readonly rings: Ring[];
  /** The way in three parts, km east and north of the last seen point, and the coast round it. */
  ways: { out: Pt[]; pattern: Pt[]; home: Pt[] } = { out: [], pattern: [], home: [] };
  coast: Pt[][] = [];
  /** The count of the runs, 1 in its fullest cell, and where it lies: middle and half its width, km. */
  readonly count = new Float32Array(N * N);
  readonly counted = { x: 0, y: 0, half: 1 };
  /** The brightest place of the count, km. At rest: where most of the runs are left if this search finds nothing. */
  left: Pt = [0, 0];
  /** Where the page has words, in CSS pixels. No line is drawn there. */
  words: readonly Box[] = [];
  /** A moment at which all of the glow shows and nothing of the route yet, s. */
  readonly fullAt = DRIFT_S + 0.6 * HOLD_S;
  /** How close together the runs lie at the most when the boat gets there: what is left later is drawn against this. */
  private full = 0;
  protected time = 0;
  private key = '';

  constructor(readonly world: E, land: ArrayBuffer) { this.rings = readLand(land); }

  abstract show(on: boolean): void;
  /** Called once for each new plan, and whenever the runs have been counted again. */
  protected planned(): void {}
  protected recounted(): void {}
  protected abstract paint(s: Scene): void;

  get now(): Search | null { return this.done.at(-1) ?? null; }
  /** The named points that carry a dot now: last seen, and once the glow is there the start of the pattern. */
  get dots(): Pt[] { return this.t > DRIFT_S ? [[0, 0], this.now!.plan.start] : [[0, 0]]; }
  get resting(): boolean { return this.t >= REST; }
  skip(): void { this.t = Math.max(this.t, REST); }

  /** Works out one search, or the next one after others that found nothing. Returns why not, if not. */
  solve(asks: readonly Ask[], sea: Sea): string | null {
    const last = asks[asks.length - 1];
    const runs = runsFor(last, sea);
    const done: Search[] = [];
    for (const [i, ask] of asks.entries()) {
      if (i) nothingThere(runs, done[i - 1].plan);
      const v = plan(ask, sea, runs, i > 0);
      if (!v.ok) return v.why;
      const p = v.plan;
      const way = [ask.harbour, p.startLatLon, p.endLatLon, ask.harbour];
      done.push({ ask, plan: p, land: crossesLand(this.rings, way) });
    }
    [this.runs, this.done, this.t, this.key, this.full] = [runs, done, 0, '', 0];
    const p = done[done.length - 1].plan;
    const arrive = p.boat.findIndex((b) => b[0] >= p.arriveH - 1e-6);
    const way = p.boat.map(([, x, y]): Pt => [x, y]);
    this.ways = { out: way.slice(0, arrive + 1), pattern: way.slice(arrive), home: [way[way.length - 1], way[0]] };
    this.coast = landNear(this.rings, last.lat, last.lon, RADIUS);
    this.planned();
    return null;
  }

  harbour(): Pt { const a = this.now!.ask; return latlonToXyKm(a.harbour[0], a.harbour[1], a.lat, a.lon); }
  /** The hour of the glow: it drifts on until the boat can be there, waits while the way out is drawn, and stays at the end of the search. */
  private drifted(): number {
    const p = this.now!.plan;
    const from = this.done.length > 1 ? this.done[this.done.length - 2].plan.endH : 0;
    return this.t < DRIFT_S ? lerp(from, p.arriveH, smooth(0.4, DRIFT_S, this.t)) : lerp(p.arriveH, p.endH, clamp((this.t - ROUTE_S - OUT_S) / PATTERN_S));
  }
  /** The hour of the boat. */
  private hour(): number {
    const p = this.now!.plan;
    let t = Math.max(0, this.t - ROUTE_S);
    if (t < OUT_S) return lerp(p.leaveH, p.arriveH, smooth(0, OUT_S, t));
    if ((t -= OUT_S) < PATTERN_S) return lerp(p.arriveH, p.endH, t / PATTERN_S);
    return lerp(p.endH, p.homeH, clamp((t - PATTERN_S) / HOME_S));
  }

  /**
   * Counts the runs at hour h on a grid and smooths it, without most of those the boat has passed by hour `seen`. The fullest
   * place is 1 until the boat leaves. From then on what is left is drawn against that, so that the water gets darker.
   */
  private recount(h: number, seen: number): void {
    const r = this.runs!;
    const { hit, arriveH } = this.now!.plan;
    if (seen >= 0 && !this.full) this.recount(arriveH, -1);
    const { mean, std } = r.spread(h);
    const half = Math.max(2, 4.4 * Math.max(...std));
    const top = countRuns(this.count, r.n, (i) => r.place(i, h), (i) => r.weight[i] * (hit[i] <= seen ? 1 - SEES : 1), { x: mean[0], y: mean[1], half }, seen < 0 ? 0 : REST_LIGHT * this.full * half * half);
    if (h === arriveH && seen < 0) this.full = top / (half * half);
    Object.assign(this.counted, { x: mean[0], y: mean[1], half });
    const best = this.count.indexOf(this.count.reduce((a, b) => Math.max(a, b)));
    this.left = [mean[0] + ((((best % N) + 0.5) / N) * 2 - 1) * half, mean[1] + (((Math.floor(best / N) + 0.5) / N) * 2 - 1) * half];
    this.recounted();
  }

  step(dt: number, draw = true): void {
    this.t += this.calm ? dt * 3 : dt;
    this.time += dt;
    const s = this.now;
    if (!draw || !s) return;
    const p = s.plan;
    // At rest the picture stands at the end of the pattern, before the way home.
    const h = this.drifted();
    const seen = this.t < ROUTE_S ? -1 : Math.min(this.hour(), p.endH);
    const key = `${h.toFixed(2)} ${seen.toFixed(2)}`;
    if (key !== this.key) { this.key = key; this.recount(h, seen); }

    // How far the boat has come.
    const now = this.hour();
    const part = (from: number, to: number): number => clamp((now - from) / Math.max(to - from, 1e-6));

    // First harbour, last seen and drift in one picture. Then it closes in on the glow, before any of the route is drawn.
    const reach = Math.min((this.counted.half / 4.4) * 1.7, 60);
    const { mean } = this.runs!.spread(p.endH);
    const way = p.boat.map(([, x, y]): Pt => [x, y]);
    const round: Pt[] = [[mean[0] - reach, mean[1] - reach], [mean[0] + reach, mean[1] + reach]];
    const far = holding(this.world.aspect, [[0, 0], this.harbour(), ...way, ...round]);
    const near = holding(this.world.aspect, [...way.slice(p.boat.findIndex((b) => b[0] >= p.arriveH - 1e-6)), ...round]);
    const s1 = this.calm ? 1 : smooth(1.7, DRIFT_S, this.t);
    const wide = Math.exp(lerp(Math.log(far.wide), Math.log(near.wide), s1));
    // The point that stays put while the picture closes in lies on the line between the two middles.
    const f = Math.abs(far.wide - near.wide) < 1e-6 ? s1 : (far.wide - wide) / (far.wide - near.wide);
    const mid: Pt = [lerp(far.mid[0], near.mid[0], f), lerp(far.mid[1], near.mid[1], f)];
    const out = p.boat.find((b) => b[0] >= Math.min(now, p.endH)) ?? p.boat[p.boat.length - 1];
    const back = clamp((now - p.endH) / (p.homeH - p.endH));
    const H = this.harbour();
    const boat: Pt = back > 0 ? [lerp(out[1], H[0], back), lerp(out[2], H[1], back)] : this.t < ROUTE_S ? H : this.between(now);
    this.paint({
      frame: { at: mid, wide, turn: 0, down: lerp(66, 58, s1), side: this.world.aspect < 1 ? 0 : 0.19 },
      out: this.t < ROUTE_S ? 0 : part(p.leaveH, p.arriveH), pattern: part(p.arriveH, p.endH), home: part(p.endH, p.homeH),
      boat, boatOn: !this.resting, glow: smooth(0, 1.2, this.t),
    });
  }

  private between(h: number): Pt {
    const b = this.now!.plan.boat;
    const i = Math.max(1, b.findIndex((q) => q[0] >= h));
    const f = clamp((h - b[i - 1][0]) / Math.max(b[i][0] - b[i - 1][0], 1e-9));
    return [lerp(b[i - 1][1], b[i][1], f), lerp(b[i - 1][2], b[i][2], f)];
  }
}
