// The game on one real buoy: the visitor taps once, the current carries the buoy away, both boats search, and the buoy shows where it was.
// This is what happens and when. How it is drawn is in scene.ts (live) and ../flat/scenes.ts (without WebGL).
import { simulateCloudCpu, cloudStats, mulberry32 } from '../model/cloud.ts';
import { driftPath, sampleCurrentUv } from '../model/drift.ts';
import { TANK_KM, type Pt } from '../model/track.ts';
import { holding, type Eye, type Frame } from '../render/view.ts';
import { N, countRuns, type Counted } from '../search/count.ts';
import { lerp, ramp, smooth } from '../story/curves.ts';
import { search, type Round, type Try } from './play.ts';

/** Seconds after the tap: the drift starts and ends, both boats have searched, the real buoy shows, the picture changes to it, the result stands. */
export const AT = { drift: 0.7, drifted: 5.4, ran: 10.4, truth: 11.0, cut: 13.6, rest: 15.0 } as const;
/** Seconds for one turn through the buoy's hours, while the visitor watches the water. */
const DAY_S = 10;
const SPECKS = 460;
const RUNS = 3000;

export interface Speck { at: Pt; /** Where it was a little earlier: the way it moves. */ from: Pt; on: number }
export interface Picture {
  frame: Frame; water: number; glow: number;
  /** How far each boat has come, km: yours (before the tap, the one that would go where the pointer is) and the app's. */
  km: readonly [number, number];
  /** How much of the day the current has carried it, 0..1. */
  drift: number;
  truth: number; aim: Pt | null;
}
/** A name for the page to write over a place, in CSS pixels. */
export interface Pin { name: string; at: { x: number; y: number } | null; below?: boolean;
  /** For a place to search: the share of the diesel that the way there burns. A thin bar shows it. */
  tank?: number }

export abstract class BeatTale<E extends Eye = Eye> {
  /** Seconds since this buoy came up, and since the visitor chose. */
  t = 0;
  since = -1;
  calm = false;
  /** Whether the picture says itself where its names stand, in `pins`. */
  readonly names: boolean = false;
  pins: Pin[] = [];
  /** The way the current takes it, as the app works it out from the real currents. */
  path: Pt[] = [];
  round: Round | null = null;
  you: Try | null = null;
  /** Where the visitor points, before the tap. `keys`: with the arrow keys. */
  aim: { at: Pt; keys: boolean } | null = null;
  /** What the tank would still look at there. Worked out without the buoy's place. */
  plan: Try | null = null;
  readonly specks: Speck[] = Array.from({ length: SPECKS }, () => ({ at: [0, 0], from: [0, 0], on: 0 }));
  readonly count = new Float32Array(N * N);
  readonly counted: Counted = { x: 0, y: 0, half: 1 };
  protected time = 0;
  /** Seconds since the picture before. */
  protected dt = 1 / 60;
  private readonly lives = new Float32Array(SPECKS);
  private readonly random = mulberry32(20261226);
  private wrapped = 0;
  protected frame: Frame = { at: [0, 0], wide: 100, turn: 0, down: 62, side: 0 };

  constructor(readonly world: E) {}
  abstract show(on: boolean): void;
  /** Called once when the three searches are known. */
  protected judged(): void {}
  protected abstract paint(p: Picture): void;

  /** Puts a new buoy on the water. */
  set(r: Round): void {
    [this.round, this.you, this.aim, this.t, this.since] = [r, null, null, 0, -1];
    this.path = driftPath(r.prepared);
    this.frame = this.framed();
    this.scatter();
  }
  drop(): void { this.round = this.you = this.aim = this.plan = null; }

  /** New specks everywhere, some of them old already. */
  protected scatter(): void { this.specks.forEach((_, i) => this.sow(i, this.random())); }

  /** What a place costs, before anyone goes there. */
  cost([x, y]: Pt): string {
    const way = Math.hypot(x, y);
    return way >= TANK_KM ? `${way.toFixed(0)} km: too far\nfor one tank` : `${way.toFixed(0)} km to get there\n${(TANK_KM - way).toFixed(0)} km left to search`;
  }

  /** The one tap. */
  choose(at: Pt): void {
    if (!this.round || this.you) return;
    this.you = search(at, this.round.truth);
    this.since = 0;
    this.aim = this.plan = null;
    const p = this.round.prepared;
    const runs = simulateCloudCpu(p, RUNS, 7).subarray(24 * RUNS * 2);
    const { mean, std } = cloudStats(runs);
    Object.assign(this.counted, { x: mean[0], y: mean[1], half: Math.max(2, 4.4 * Math.max(...std)) });
    countRuns(this.count, RUNS, (i) => [runs[2 * i], runs[2 * i + 1]], () => 1, this.counted);
    this.judged();
  }
  get resting(): boolean { return this.since >= AT.rest; }
  skip(): void { if (this.you) this.since = Math.max(this.since, AT.rest); }
  again(): void { if (this.you) this.since = 0; }

  /** Km of diesel a boat burns until it finds the buoy or the tank is empty. */
  static stop(t: Try): number { return t.after ?? TANK_KM; }
  /** Km burnt so far: yours, and the app's. */
  get burnt(): [number, number] {
    const { you, round: r, since: s } = this;
    if (!you || !r || s < 0) return [0, 0];
    // Both at the same speed: the one that finds it first stops first.
    const x = ramp(AT.drifted + 0.7, AT.ran, s);
    const km = TANK_KM * (0.6 * x * x * (3 - 2 * x) + 0.4 * x);
    return [Math.min(km, BeatTale.stop(you)), Math.min(km, BeatTale.stop(r.app))];
  }

  /** Hours after last seen that the moving water stands for. */
  hour(): number {
    const p = this.round!.prepared;
    if (this.drifting) return this.drift * (p.tEndH - p.tStartH);
    return this.calm ? (p.tEndH - p.tStartH) / 2 : ((this.t % DAY_S) / DAY_S) * (p.tEndH - p.tStartH);
  }
  private get drifting(): boolean { return this.since >= AT.drift && this.since < AT.drifted; }
  get drift(): number { return this.since < 0 ? 0 : ramp(AT.drift, AT.drifted, this.since); }

  private sow(i: number, life: number): void {
    const { frame: f, random } = this;
    const a = this.world.aspect;
    const across = f.wide * (a / Math.max(0.62, a)) * Math.min(1.9, Math.max(1, 1.15 / a));
    const s = this.specks[i];
    s.at = this.square ? [f.at[0] + (random() - 0.5) * f.wide, f.at[1] + (random() - 0.5) * f.wide] : [f.at[0] + (random() - 0.5) * across * 1.35 - f.side * f.wide, f.at[1] + (random() - 0.5) * (across / a) * 1.7];
    s.from = [...s.at];
    this.lives[i] = life;
  }

  /** The water as the model reads it: five points of current data for this buoy, blended straight in between. Nothing finer. */
  private flow(dt: number): void {
    const p = this.round!.prepared;
    const span = p.tEndH - p.tStartH;
    const hours = this.calm ? 0 : (dt / (this.drifting ? AT.drifted - AT.drift : DAY_S)) * span;
    const h = p.tStartH + this.hour();
    const turn = Math.floor(this.t / DAY_S);
    const again = turn !== this.wrapped;
    this.wrapped = turn;
    // At the end of the day the water starts over, so all specks fade out before and in after it.
    const edge = this.calm || this.drifting ? 1 : smooth(0, 0.06, (this.t % DAY_S) / DAY_S) * (1 - smooth(0.94, 1, (this.t % DAY_S) / DAY_S));
    this.specks.forEach((s, i) => {
      this.lives[i] += this.calm ? 0 : dt / 5;
      if (this.lives[i] > 1 || again) this.sow(i, again ? this.random() : 0);
      const [u, v] = sampleCurrentUv(p, s.at[0], s.at[1], h);
      s.at[0] += u * hours;
      s.at[1] += v * hours;
      s.from = [s.at[0] - 1.9 * u, s.at[1] - 1.9 * v];
      s.on = edge * Math.min(1, 6 * Math.min(this.lives[i], 1 - this.lives[i]) + (this.calm ? 1 : 0));
    });
  }

  /** Whether the specks fill a square round the middle of the picture. */
  protected get square(): boolean { return false; }
  protected framed(): Frame {
    const { world: w, round: r, you } = this;
    const upright = w.aspect < 1;
    // Before the tap the picture is the same for every buoy: it must not give anything away.
    const near: Frame = { at: [0, upright ? -12 : 0], wide: upright ? 84 : 168, turn: 0, down: 62, side: 0 };
    if (!r || !you) return near;
    const pts = [you, r.app].flatMap((t) => t.track).concat([r.truth, [0, 0]]);
    const [xs, ys] = [pts.map((p) => p[0]), pts.map((p) => p[1])];
    const [w0, h0] = [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
    const middle: Pt = [Math.max(...xs) - w0 / 2, Math.max(...ys) - h0 / 2];
    // On a phone the words stand above and the buttons below, so the picture has the middle to itself.
    const { mid, wide } = upright ? { wide: Math.max(0.98 * w0, 0.72 * h0, 30), mid: [middle[0] + 0.06 * w0, middle[1]] as Pt } : holding(w.aspect, pts, 40);
    if (upright) mid[1] -= 0.12 * wide;
    const f = this.calm ? 1 : smooth(0, 1.6, this.since);
    return { at: [lerp(near.at[0], mid[0], f), lerp(near.at[1], mid[1], f)], wide: Math.exp(lerp(Math.log(near.wide), Math.log(wide), f)), turn: 0, down: 62, side: upright ? 0 : 0.19 * f };
  }

  step(dt: number, draw = true): void {
    this.t += dt;
    this.time += dt;
    this.dt = Math.min(0.1, dt);
    if (this.you) this.since += this.calm ? dt * 3 : dt;
    if (!this.round) return;
    this.frame = this.framed();
    this.flow(dt);
    if (!this.you) {
      const at = this.aim?.at;
      if (!at) this.plan = null;
      else if (!this.plan || this.plan.centre[0] !== at[0] || this.plan.centre[1] !== at[1]) this.plan = search(at, [1e6, 1e6]);
    }
    if (!draw) return;
    const s = this.since;
    this.paint({
      frame: this.frame,
      water: smooth(0, 1.2, this.t) * (s < 0 ? 1 : lerp(1, 0.45, smooth(AT.drifted, AT.ran, s))),
      glow: s < 0 ? 0 : smooth(AT.ran, AT.truth, s), km: this.plan ? [TANK_KM, 0] : this.burnt,
      drift: this.drift, truth: s < 0 ? 0 : smooth(AT.truth - 0.2, AT.truth + 0.6, s), aim: this.aim?.at ?? null,
    });
  }
}
