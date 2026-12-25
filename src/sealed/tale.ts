// The sealed buoys, all drawn from one start like the 173, but never together with them. Cold: where the app says a buoy
// will be. When its answer is in, the light moves to where the buoy really was, and burns if the app's search finds it.
import type { Eye, Frame } from '../render/view.ts';
import { clamp, lerp, smooth } from '../story/curves.ts';
import type { Pt } from '../model/track.ts';
import type { Sealed, Sheet } from './data.ts';

/** Seconds: the predictions run out from the start, then the answers come in, then rest. */
export const AT = { out: 1.2, there: 4.4, answers: 5.2, answered: 7.4 } as const;

export abstract class RoundsTale<E extends Eye = Eye> {
  t = 0;
  calm = false;
  sheet: Sheet | null = null;
  picked: number | null = null;
  /** The visitor's own guess for one buoy: which one, and where. While it is being placed nothing gives the app's away. */
  guess: { of: number; at: Pt | null } | null = null;
  /** Per buoy: where its light stands, how warm it burns, how much of the cold speck shows. The last one is the visitor's guess. */
  spots: Pt[] = [];
  lit = new Float32Array(0);
  seen = new Float32Array(0);
  protected time = 0;

  constructor(readonly world: E) {}
  protected abstract paint(f: Frame): void;

  set(sheet: Sheet): void {
    this.drop();
    this.sheet = sheet;
    this.spots = [...sheet.cases.map((c): Pt => [...c.pred]), [0, 0]];
    this.lit = new Float32Array(this.spots.length);
    this.seen = new Float32Array(this.spots.length);
    this.t = 0;
    this.picked = this.guess = null;
  }
  drop(): void { this.sheet = null; this.spots = []; }
  get answered(): Sealed[] { return this.sheet?.cases.filter((c) => c.score) ?? []; }
  get rest(): number { return this.answered.length ? AT.answered : AT.there; }
  get resting(): boolean { return this.t >= this.rest; }
  skip(): void { this.t = Math.max(this.t, this.rest); }

  private where(c: Sealed): Pt {
    const f = this.calm ? 1 : smooth(AT.out, AT.there, this.t);
    const g = c.score ? (this.calm ? 1 : smooth(AT.answers, AT.answered, this.t)) : 0;
    return [lerp(c.pred[0] * f, c.score?.truth[0] ?? 0, g), lerp(c.pred[1] * f, c.score?.truth[1] ?? 0, g)];
  }
  placeOf(i: number): Pt { return this.where(this.sheet!.cases[i]); }

  step(dt: number, draw = true): void {
    this.t += dt;
    this.time += dt;
    const { sheet: s, lit, seen } = this;
    const aiming = this.guess !== null && this.guess.at === null;
    const only = this.guess ? this.guess.of : -1;
    s?.cases.forEach((c, i) => {
      this.spots[i] = this.where(c);
      const on = c.score?.foundApp ? smooth(AT.answered - 0.8, AT.answered, this.t) : 0;
      const hide = aiming || (only >= 0 && only !== i);
      const [a, b] = [hide ? 0 : on * (i === this.picked ? 1.7 : 0.95), hide ? 0 : (i === this.picked || i === only ? 5 : 1.5) * smooth(0.2, 1.4, this.t)];
      lit[i] += (a - lit[i]) * clamp(dt * 8);
      seen[i] += (b - seen[i]) * clamp(dt * 8);
    });
    if (s) {
      const g = this.guess?.at;
      if (g) this.spots[s.cases.length] = g;
      seen[s.cases.length] = g ? 5 : 0;
    }
    if (!draw) return;
    const { aspect } = this.world;
    const upright = aspect < 1;
    const a = Math.max(0.62, aspect);
    const far = Math.max(18, ...(s?.cases.map((c) => Math.max(Math.hypot(...c.pred), c.score ? Math.hypot(...c.score.truth) : 0)) ?? []));
    // Wide enough for nearly all; the page says how many lie outside.
    const wide = Math.min(far * 2.5, 210) * (upright ? 1.1 : 1.75);
    const rest = this.calm ? 1 : smooth(this.rest - 1.6, this.rest + 0.4, this.t);
    this.paint({ at: [0, upright ? (-0.33 * wide / a) * rest : 0], wide: wide * lerp(0.62, 1, this.calm ? 1 : smooth(0, AT.there + 0.6, this.t)), turn: 0, down: 60, side: (upright ? 0 : 0.185) * rest });
  }

  at(x: number, y: number): number | null {
    let [best, k]: [number, number | null] = [26, null];
    this.sheet?.cases.forEach((c, i) => {
      const p = this.world.toScreen(...this.where(c));
      const d = p ? Math.hypot(p.x - x, p.y - y) : Infinity;
      if (d < best) [best, k] = [d, i];
    });
    return k;
  }
}
