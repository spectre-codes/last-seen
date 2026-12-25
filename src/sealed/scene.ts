// The sealed buoys, all drawn from one start like the 173, but never together with them. Cold: where the app says a buoy
// will be. When its answer is in, the light moves to where the buoy really was, and burns if the app's search finds it.
import { Lights } from '../render/lights.ts';
import { viewOver } from '../render/view.ts';
import type { World } from '../render/world.ts';
import { clamp, lerp, smooth } from '../story/curves.ts';
import type { Pt } from '../model/track.ts';
import type { Sealed, Sheet } from './data.ts';

/** Seconds: the predictions run out from the start, then the answers come in, then rest. */
export const AT = { out: 1.2, there: 4.4, answers: 5.2, answered: 7.4 } as const;

export class Rounds {
  t = 0;
  calm = false;
  sheet: Sheet | null = null;
  picked: number | null = null;
  /** The visitor's own guess for one buoy: which one, and where. While it is being placed nothing gives the app's away. */
  guess: { of: number; at: Pt | null } | null = null;
  private lights: Lights | null = null;
  private time = 0;

  constructor(readonly world: World) {}

  set(sheet: Sheet): void {
    this.drop();
    this.sheet = sheet;
    this.lights = new Lights(this.world.origin, this.world.res, [...sheet.cases.map((c) => c.pred), [0, 0]]);
    this.lights.mesh.visible = true;
    this.world.marks.add(this.lights.mesh);
    this.t = 0;
    this.picked = this.guess = null;
  }
  drop(): void {
    if (this.lights) { this.world.marks.remove(this.lights.mesh); this.lights.mesh.geometry.dispose(); }
    this.lights = this.sheet = null;
  }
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
    const { lights: l, sheet: s, world: w } = this;
    const at = l?.mesh.geometry.getAttribute('at');
    const aiming = this.guess !== null && this.guess.at === null;
    const only = this.guess ? this.guess.of : -1;
    s?.cases.forEach((c, i) => {
      const [x, y] = this.where(c);
      at!.setXY(i, x, y);
      const on = c.score?.foundApp ? smooth(AT.answered - 0.8, AT.answered, this.t) : 0;
      const hide = aiming || (only >= 0 && only !== i);
      const [a, b] = [hide ? 0 : on * (i === this.picked ? 1.7 : 0.95), hide ? 0 : (i === this.picked || i === only ? 5 : 1.5) * smooth(0.2, 1.4, this.t)];
      l!.lit[i] += (a - l!.lit[i]) * clamp(dt * 8);
      l!.seen[i] += (b - l!.seen[i]) * clamp(dt * 8);
    });
    if (l && s) { // the last light is the visitor's guess
      const g = this.guess?.at;
      if (g) at!.setXY(s.cases.length, ...g);
      l.seen[s.cases.length] = g ? 5 : 0;
      at!.needsUpdate = true;
    }
    if (!draw) return;
    l?.push();
    const aspect = w.camera.aspect;
    const upright = aspect < 1;
    const a = Math.max(0.62, aspect);
    const far = Math.max(18, ...(s?.cases.map((c) => Math.max(Math.hypot(...c.pred), c.score ? Math.hypot(...c.score.truth) : 0)) ?? []));
    // Wide enough for nearly all; the page says how many lie outside.
    const wide = Math.min(far * 2.5, 210) * (upright ? 1.1 : 1.75);
    const rest = this.calm ? 1 : smooth(this.rest - 1.6, this.rest + 0.4, this.t);
    const view = viewOver([0, upright ? (-0.33 * wide / a) * rest : 0], wide * lerp(0.62, 1, this.calm ? 1 : smooth(0, AT.there + 0.6, this.t)), 0, 60, 28, a, (upright ? 0 : 0.185) * rest);
    if (l) l.u.uSize.value = 0.95;
    const none = { x: 0, y: 0, gain: 0, size: 1 };
    w.fade = 1;
    w.render({
      low: view, high: view, mix: 1, points: [none, none],
      light: { glow: 0, lamp: [0, 0], lampI: 0, boat: [0, 0], boatI: 0, own: 0.62, pool: [0, 0], cut: [0, 0], dawn: 0, sunrise: 0, gap: [0, 0, 0, 0], gapSize: [6000, 9000] },
    }, this.time);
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
