// The game on one real buoy: the water moves, the visitor taps once, all three searches run, and the buoy shows where it was.
// This is what happens and when. How it is drawn is in scene.ts (live) and ../flat/scenes.ts (without WebGL).
import { simulateCloudCpu, cloudStats, mulberry32 } from '../model/cloud.ts';
import { sampleCurrentUv } from '../model/drift.ts';
import type { Pt } from '../model/track.ts';
import { holding, type Eye, type Frame } from '../render/view.ts';
import { N, countRuns, type Counted } from '../search/count.ts';
import { clamp, lerp, smooth } from '../story/curves.ts';
import { search, type Round, type Try } from './play.ts';

/** Seconds after the tap: your search runs, then all three stand there, then the real buoy. */
export const AT = { ran: 3.6, all: 5.6, truth: 6.0, rest: 7.2 } as const;
/** Seconds for one turn through the buoy's hours, while the visitor watches the water. */
const DAY_S = 10;
const SPECKS = 520;
const RUNS = 3000;

export interface Speck { at: Pt; /** Where it was a little earlier: the way it moves. */ from: Pt; on: number }
export interface Picture {
  frame: Frame; water: number; glow: number;
  /** How far each search has come, 0 to 1: yours, last seen, the app. */
  share: readonly [number, number, number];
  truth: number; aim: Pt | null;
}

export abstract class BeatTale<E extends Eye = Eye> {
  /** Seconds since this buoy came up, and since the visitor chose. */
  t = 0;
  since = -1;
  calm = false;
  round: Round | null = null;
  you: Try | null = null;
  /** Where the visitor points, before the tap. `keys`: with the arrow keys. */
  aim: { at: Pt; keys: boolean } | null = null;
  readonly specks: Speck[] = Array.from({ length: SPECKS }, () => ({ at: [0, 0], from: [0, 0], on: 0 }));
  readonly count = new Float32Array(N * N);
  readonly counted: Counted = { x: 0, y: 0, half: 1 };
  protected time = 0;
  private readonly lives = new Float32Array(SPECKS);
  private readonly random = mulberry32(20261226);
  private wrapped = 0;
  private frame: Frame = { at: [0, 0], wide: 100, turn: 0, down: 62, side: 0 };

  constructor(readonly world: E) {}
  abstract show(on: boolean): void;
  /** Called once when the three searches are known. */
  protected judged(): void {}
  protected abstract paint(p: Picture): void;

  /** Puts a new buoy on the water. */
  set(r: Round): void {
    [this.round, this.you, this.aim, this.t, this.since] = [r, null, null, 0, -1];
    this.frame = this.framed();
    this.specks.forEach((_, i) => this.sow(i, this.random()));
  }
  drop(): void { this.round = this.you = this.aim = null; }

  /** The one tap. */
  choose(at: Pt): void {
    if (!this.round || this.you) return;
    this.you = search(at, this.round.truth);
    this.since = 0;
    this.aim = null;
    const p = this.round.prepared;
    const runs = simulateCloudCpu(p, RUNS, 7).subarray(24 * RUNS * 2);
    const { mean, std } = cloudStats(runs);
    Object.assign(this.counted, { x: mean[0], y: mean[1], half: Math.max(2, 4.4 * Math.max(...std)) });
    countRuns(this.count, RUNS, (i) => [runs[2 * i], runs[2 * i + 1]], () => 1, this.counted);
    this.judged();
  }
  get resting(): boolean { return this.since >= AT.rest; }
  skip(): void { if (this.you) this.since = Math.max(this.since, AT.rest); }

  /** Hours after last seen that the moving water stands for. */
  hour(): number { const p = this.round!.prepared; return this.calm ? (p.tEndH - p.tStartH) / 2 : ((this.t % DAY_S) / DAY_S) * (p.tEndH - p.tStartH); }

  private sow(i: number, life: number): void {
    const { frame: f, random } = this;
    const a = this.world.aspect;
    const across = f.wide * (a / Math.max(0.62, a)) * Math.min(1.9, Math.max(1, 1.15 / a));
    const s = this.specks[i];
    s.at = [f.at[0] + (random() - 0.5) * across * 1.35 - f.side * f.wide, f.at[1] + (random() - 0.5) * (across / a) * 1.7];
    s.from = [...s.at];
    this.lives[i] = life;
  }

  /** The water as the model reads it: five points of current data for this buoy, blended straight in between. Nothing finer. */
  private flow(dt: number): void {
    const p = this.round!.prepared;
    const span = p.tEndH - p.tStartH;
    const hours = this.calm ? 0 : (dt / DAY_S) * span;
    const h = p.tStartH + this.hour();
    const turn = Math.floor(this.t / DAY_S);
    const again = turn !== this.wrapped;
    this.wrapped = turn;
    // At the end of the day the water starts over, so all specks fade out before and in after it.
    const edge = this.calm ? 1 : smooth(0, 0.06, (this.t % DAY_S) / DAY_S) * (1 - smooth(0.94, 1, (this.t % DAY_S) / DAY_S));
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

  private framed(): Frame {
    const { world: w, round: r, you } = this;
    const upright = w.aspect < 1;
    // Before the tap the picture is the same for every buoy: it must not give anything away.
    const near = { at: [0, upright ? -12 : 0] as Pt, wide: upright ? 84 : 168 };
    if (!r || !you) return { ...near, turn: 0, down: 62, side: 0 };
    const pts = [you, r.seen, r.app].flatMap((s) => s.track).concat([r.truth]);
    // On a phone the words stand above and the buttons below, so the picture has the middle to itself.
    const [xs, ys] = [pts.map((p) => p[0]), pts.map((p) => p[1])];
    const [w0, h0] = [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
    const { mid, wide } = upright ? { wide: Math.max(0.98 * w0, 0.72 * h0, 30), mid: [Math.max(...xs) - w0 / 2 + 0.06 * w0, Math.max(...ys) - h0 / 2] as Pt } : holding(w.aspect, pts, 40);
    if (upright) mid[1] -= 0.12 * wide;
    const f = this.calm ? 1 : smooth(AT.ran - 0.6, AT.all, this.since);
    return { at: [lerp(near.at[0], mid[0], f), lerp(near.at[1], mid[1], f)], wide: Math.exp(lerp(Math.log(near.wide), Math.log(wide), f)), turn: 0, down: 62, side: upright ? 0 : 0.19 * f };
  }

  step(dt: number, draw = true): void {
    this.t += dt;
    this.time += dt;
    if (this.you) this.since += this.calm ? dt * 3 : dt;
    if (!this.round) return;
    this.frame = this.framed();
    this.flow(dt);
    if (!draw) return;
    const s = this.since;
    const others = s < 0 ? 0 : smooth(AT.ran, AT.all, s);
    this.paint({
      frame: this.frame,
      water: smooth(0, 1.2, this.t) * (s < 0 ? 1 : lerp(1, 0.32, smooth(0.4, AT.ran, s))),
      glow: others, share: [s < 0 ? 0 : clamp(s / AT.ran), others, others],
      truth: s < 0 ? 0 : smooth(AT.truth, AT.truth + 0.7, s), aim: this.aim?.at ?? null,
    });
  }
}
