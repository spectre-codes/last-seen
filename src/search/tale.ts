// The working tool: where the missing one may be by now, and the way for one boat and one tank.
// This is what happens and when. How it is drawn is in tool.ts (live) and ../flat/scenes.ts (without WebGL).
import type { Pt } from '../model/track.ts';
import { latlonToXyKm } from '../model/geo.ts';
import type { Eye, Frame } from '../render/view.ts';
import { clamp, lerp, smooth } from '../story/curves.ts';
import { crossesLand, landNear, readLand, type Ring } from './land.ts';
import { runsFor, nothingThere, plan, type Ask, type Plan } from './plan.ts';
import type { Runs } from './drifting.ts';
import type { Sea } from './sea.ts';

/** Cells to a side of the grid on which the runs are counted. */
export const N = 144;
/** Seconds: the drift, the way out, the pattern, the way home, then rest. */
export const DRIFT_S = 4.2;
const OUT_S = 2.4;
const PATTERN_S = 4.2;
const HOME_S = 0.7;
export const REST = DRIFT_S + OUT_S + PATTERN_S + HOME_S;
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
  protected time = 0;
  private key = '';

  constructor(readonly world: E, land: ArrayBuffer) { this.rings = readLand(land); }

  abstract show(on: boolean): void;
  /** Called once for each new plan, and whenever the runs have been counted again. */
  protected planned(): void {}
  protected recounted(): void {}
  protected abstract paint(s: Scene): void;

  get now(): Search | null { return this.done.at(-1) ?? null; }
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
    [this.runs, this.done, this.t, this.key] = [runs, done, 0, ''];
    const p = done[done.length - 1].plan;
    const arrive = p.boat.findIndex((b) => b[0] >= p.arriveH - 1e-6);
    const way = p.boat.map(([, x, y]): Pt => [x, y]);
    this.ways = { out: way.slice(0, arrive + 1), pattern: way.slice(arrive), home: [way[way.length - 1], way[0]] };
    this.coast = landNear(this.rings, last.lat, last.lon, RADIUS);
    this.planned();
    return null;
  }

  harbour(): Pt { const a = this.now!.ask; return latlonToXyKm(a.harbour[0], a.harbour[1], a.lat, a.lon); }
  /** Hours after last seen that the picture shows. */
  hour(): number {
    const p = this.now!.plan;
    const from = this.done.length > 1 ? this.done[this.done.length - 2].plan.endH : 0;
    if (this.t < DRIFT_S) return lerp(from, p.leaveH, smooth(0.4, DRIFT_S, this.t));
    let t = this.t - DRIFT_S;
    if (t < OUT_S) return lerp(p.leaveH, p.arriveH, smooth(0, OUT_S, t));
    if ((t -= OUT_S) < PATTERN_S) return lerp(p.arriveH, p.endH, t / PATTERN_S);
    return lerp(p.endH, p.homeH, clamp((t - PATTERN_S) / HOME_S));
  }

  /** Counts what is left of the runs at hour h on a grid and smooths it. The fullest place is 1. */
  private recount(h: number): void {
    const r = this.runs!;
    const { hit } = this.now!.plan;
    const { mean, std } = r.spread(h);
    const half = Math.max(2, 4.4 * Math.max(...std));
    let a = new Float32Array(N * N);
    for (let i = 0; i < r.n; i++) {
      const [x, y] = r.place(i, h);
      const [cx, cy] = [((x - mean[0]) / half * 0.5 + 0.5) * N - 0.5, ((y - mean[1]) / half * 0.5 + 0.5) * N - 0.5];
      const [ix, iy] = [Math.round(cx), Math.round(cy)];
      if (ix >= 0 && iy >= 0 && ix < N && iy < N) a[iy * N + ix] += r.weight[i] * (hit[i] <= h ? 0.2 : 1);
    }
    const k = Array.from({ length: 13 }, (_, i) => Math.exp(-0.5 * ((i - 6) / 2.4) ** 2));
    for (const step of [1, N]) {
      const b = new Float32Array(N * N);
      for (let i = 0; i < b.length; i++) { let s = 0; for (let j = -6; j <= 6; j++) s += (a[i + j * step] ?? 0) * k[j + 6]; b[i] = s; }
      a = b;
    }
    let top = 0;
    for (const v of a) if (v > top) top = v;
    for (let i = 0; i < a.length; i++) this.count[i] = a[i] / top;
    Object.assign(this.counted, { x: mean[0], y: mean[1], half });
    this.recounted();
  }

  step(dt: number, draw = true): void {
    this.t += this.calm ? dt * 3 : dt;
    this.time += dt;
    const s = this.now;
    if (!draw || !s) return;
    const p = s.plan;
    // At rest the picture stands at the end of the pattern, before the way home.
    const h = Math.min(this.hour(), p.endH);
    const key = h.toFixed(2);
    if (key !== this.key) { this.key = key; this.recount(h); }

    // How far the boat has come.
    const now = this.hour();
    const part = (from: number, to: number): number => clamp((now - from) / Math.max(to - from, 1e-6));

    // First harbour, last seen and drift in one picture. Then the camera goes with the boat, until the pattern fills it.
    const reach = Math.min((this.counted.half / 4.4) * 1.7, 60);
    const { mean } = this.runs!.spread(p.endH);
    const way = p.boat.map(([, x, y]): Pt => [x, y]);
    const round: Pt[] = [[mean[0] - reach, mean[1] - reach], [mean[0] + reach, mean[1] + reach]];
    const far = this.frame([[0, 0], this.harbour(), ...way, ...round]);
    const near = this.frame([...way.slice(p.boat.findIndex((b) => b[0] >= p.arriveH - 1e-6)), ...round]);
    const s1 = this.calm ? 1 : smooth(DRIFT_S + 0.5, DRIFT_S + OUT_S + 1.4, this.t);
    const wide = Math.exp(lerp(Math.log(far.wide), Math.log(near.wide), s1));
    // The point that stays put while the picture closes in lies on the line between the two middles.
    const f = Math.abs(far.wide - near.wide) < 1e-6 ? s1 : (far.wide - wide) / (far.wide - near.wide);
    const mid: Pt = [lerp(far.mid[0], near.mid[0], f), lerp(far.mid[1], near.mid[1], f)];
    const out = p.boat.find((b) => b[0] >= Math.min(now, p.endH)) ?? p.boat[p.boat.length - 1];
    const back = clamp((now - p.endH) / (p.homeH - p.endH));
    const H = this.harbour();
    const boat: Pt = back > 0 ? [lerp(out[1], H[0], back), lerp(out[2], H[1], back)] : this.t < DRIFT_S ? H : this.between(now);
    this.paint({
      frame: { at: mid, wide, turn: 0, down: lerp(66, 58, s1), side: this.world.aspect < 1 ? 0 : 0.19 },
      out: this.t < DRIFT_S ? 0 : part(p.leaveH, p.arriveH), pattern: part(p.arriveH, p.endH), home: part(p.endH, p.homeH),
      boat, boatOn: !this.resting, glow: smooth(0, 1.2, this.t),
    });
  }

  /** Middle and width of a picture that holds these points beside the words (below them on a phone). */
  private frame(pts: readonly Pt[]): { mid: Pt; wide: number } {
    const { aspect } = this.world;
    const upright = aspect < 1;
    const a = Math.max(0.62, aspect);
    const [x0, x1] = [Math.min(...pts.map((q) => q[0])), Math.max(...pts.map((q) => q[0]))];
    const [y0, y1] = [Math.min(...pts.map((q) => q[1])), Math.max(...pts.map((q) => q[1]))];
    const wide = Math.max((x1 - x0) * (upright ? 1.35 : 1.3 / 0.6), (y1 - y0) * a * (upright ? 2.9 : 1.32), 24);
    return { mid: [(x0 + x1) / 2, (y0 + y1) / 2 - (upright ? (0.37 * wide) / a : 0)], wide };
  }

  private between(h: number): Pt {
    const b = this.now!.plan.boat;
    const i = Math.max(1, b.findIndex((q) => q[0] >= h));
    const f = clamp((h - b[i - 1][0]) / Math.max(b[i][0] - b[i - 1][0], 1e-9));
    return [lerp(b[i - 1][1], b[i][1], f), lerp(b[i - 1][2], b[i][2], f)];
  }
}
