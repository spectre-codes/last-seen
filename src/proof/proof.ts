// The proof: 173 real buoys, all drawn from one start. First the search round the last seen point, then the app's, then
// what both lose. Told once like a film; then it rests, and the visitor can look for themselves.
import { Lights } from '../render/lights.ts';
import { viewOver } from '../render/view.ts';
import type { View, World } from '../render/world.ts';
import { clamp, lerp, smooth } from '../story/curves.ts';
import { LIGHTS, TANK_KM, found, type Light, type Search } from './field.ts';

/** Seconds at which each thing starts. */
export const AT = { ask: 4.4, first: 5.3, firstDone: 9.3, pull: 10.0, pulled: 18.4, dark: 18.6, app: 19.2, second: 20.4, secondDone: 25.0, near: 27.4, swap: 31.0, left: 34.4, rest: 39.4 } as const;
/** Buoys that drifted less than this are the ones the simple search is good at, km. */
const CLOSE_KM = 10;

export class Proof {
  t = 0;
  readonly lights: Lights;
  /** At rest: which search is shown, which group stands out, and the buoy that was tapped. */
  search: Search = 1;
  only: ((l: Light) => boolean) | null = null;
  picked: number | null = null;
  calm = false;
  private time = 0;
  private cam!: View;

  constructor(readonly world: World) {
    this.lights = new Lights(world.origin, world.res, LIGHTS.map((l) => l.at));
    world.marks.add(this.lights.mesh);
  }

  get resting(): boolean { return this.t >= AT.rest; }
  start(): void {
    this.t = 0;
    this.only = this.picked = null;
    this.search = 1;
    this.lights.lit.fill(0);
    this.lights.seen.fill(0);
  }
  skip(): void { this.t = Math.max(this.t, AT.rest); }
  show(on: boolean): void { this.lights.mesh.visible = on; }

  /** How many the search has found by now. */
  count(s: Search): number {
    return LIGHTS.filter((l) => this.on(l, s)).length;
  }
  private when(l: Light, s: Search): number {
    const [from, to] = s === 0 ? [AT.first, AT.firstDone] : [AT.second, AT.secondDone];
    // They come on in the order in which the boat would have reached them.
    return lerp(from, to, l.reach[s]! / TANK_KM);
  }
  private on(l: Light, s: Search): boolean { return l.reach[s] !== null && this.t >= this.when(l, s); }

  /** How warm a light should burn, and how much of the cold speck should show. */
  private wants(l: Light, i: number): [number, number] {
    const { t } = this;
    if (this.resting) {
      const out = this.only !== null && !this.only(l);
      const me = i === this.picked;
      return [l.reach[this.search] !== null ? (out ? 0.06 : me ? 1.7 : 0.9) : 0, out ? 0.4 : me ? 5 : 1.25];
    }
    if (t >= AT.left) return [0, l.reach[1] === null ? 2.6 : 0.35];
    if (t >= AT.near) {
      const s: Search = t < AT.swap ? 0 : 1;
      const close = l.km < CLOSE_KM;
      return [close && l.reach[s] !== null && t > AT.near + 0.7 ? 1 : 0, close ? 1.6 : 0.5];
    }
    const s: Search = t < AT.dark ? 0 : 1;
    const lit = this.on(l, s);
    return [lit ? 1 + 1.4 * Math.exp(-3 * (t - this.when(l, s))) : 0, 1.35 * smooth(0.2, 2.6, t - 1.4 * (l.km / 100))];
  }

  private camera(): View {
    const aspect = this.world.camera.aspect;
    const upright = aspect < 1;
    // Held upright a phone sees less to the sides, so everything is framed from further out.
    const a = Math.max(0.62, aspect);
    const { t } = this;
    const turn = this.calm ? 0 : 0.0035 * t;
    const wide = 208;
    const near = smooth(AT.near - 0.6, AT.near + 1.6, t) * (1 - smooth(AT.left - 0.4, AT.left + 2.4, t));
    const out = smooth(AT.pull, AT.pulled, t);
    const rest = smooth(AT.rest - 0.6, AT.rest + 1.8, t);
    const w = Math.exp(lerp(lerp(Math.log(40), Math.log(wide), out), Math.log(36), near)) * (1 + (upright ? 0.05 : 0.10) * rest);
    const c = out * (1 - near);
    return viewOver([11 * c, lerp(4 * c, upright ? -112 : 0, rest)], w, turn, lerp(56, 60, rest), 28, a, (upright ? 0 : 0.185) * rest);
  }

  step(dt: number, draw = true): void {
    this.t += dt;
    this.time += dt;
    const { lit, seen } = this.lights;
    LIGHTS.forEach((l, i) => {
      const [a, b] = this.wants(l, i);
      lit[i] += (a - lit[i]) * clamp(dt * (a > lit[i] ? 14 : 5));
      seen[i] += (b - seen[i]) * clamp(dt * 4);
    });
    this.cam = this.camera();
    if (!draw) return;
    this.lights.push();
    const w = this.world;
    this.lights.u.uSize.value = lerp(1.0, 0.82, smooth(60, 200, (this.cam.alt / 1000)));
    w.fade = 1;
    const none = { x: 0, y: 0, gain: 0, size: 1 };
    w.render({
      low: this.cam, high: this.cam, mix: 1, points: [none, none],
      // Dark water, no clouds: the buoys come from every ocean, so no real sky belongs over this picture.
      light: { glow: 0, lamp: [0, 0], lampI: 0, boat: [0, 0], boatI: 0, own: 0.62, pool: [0, 0], cut: [0, 0], dawn: 0, sunrise: 0, gap: [0, 0, 0, 0], gapSize: [600, 900] },
    }, this.time);
  }

  /** The light nearest to a point on the page, within reach of a finger. */
  at(x: number, y: number): number | null {
    let [best, k]: [number, number | null] = [26, null];
    LIGHTS.forEach((l, i) => {
      const p = this.world.toScreen(...l.at);
      const d = p ? Math.hypot(p.x - x, p.y - y) : Infinity;
      if (d < best) [best, k] = [d, i];
    });
    return k;
  }
  /** How many buoys lie outside the picture right now. */
  outside(): Light[] { return LIGHTS.filter((l) => { const p = this.world.toScreen(...l.at); return !p || p.x < 0 || p.x > innerWidth || p.y < 0 || p.y > innerHeight; }); }
  /** Found within the close group by each search. */
  readonly close = ([0, 1] as const).map((s) => found(s, LIGHTS.filter((l) => l.km < CLOSE_KM)).length) as [number, number];
}
