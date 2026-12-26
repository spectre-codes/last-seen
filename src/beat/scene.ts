// The game on the real sea at sunrise, in four pictures: where would you search, how the current carries it, both searches,
// and the buoy itself. A whole day of drift is drawn on a few hundred metres of water. What happens, and when, is in tale.ts.
import * as THREE from 'three';
import { TANK_KM, type Pt } from '../model/track.ts';
import type { Boat } from '../render/boat.ts';
import type { Buoy } from '../render/buoy.ts';
import type { Point } from '../render/grade.ts';
import { viewOver, type Frame } from '../render/view.ts';
import type { View, World } from '../render/world.ts';
import { lerp, smooth } from '../story/curves.ts';
import type { Daylight } from '../story/light.ts';
import { sampleCurrentUv } from '../model/drift.ts';
import { Surface } from './surface.ts';
import { AT, BeatTale, type Picture } from './tale.ts';
import { along, rounded, type Way } from './way.ts';

const RAD = Math.PI / 180;
/** Seconds a picture takes to go dark or to come back. */
const DARK = 0.3;
/** Height of the Sun, degrees: over the game, and over the buoy. */
const SUN = { game: 5, buoy: 3.2 } as const;

/** One picture: `at` (km) in the middle, `wide` km across, drawn on `metres` of sea. `boat`: how many times its size a boat is drawn. */
interface Shot { at: Pt; wide: number; metres: number; down: number; raise: number; side: number; boat: number }

/** What the film owns and the game borrows. `beside`: where the Sun comes up behind the buoy. */
export interface Lent { daylight: Daylight; float: Buoy; boat: Boat; second: () => Boat; beside: number }

export class Beat extends BeatTale<World> {
  override readonly names = true;
  private readonly home: Pt;
  private readonly surface = new Surface();
  private was: { x: number; y: number; heading: number; fuel: number; away: boolean; size: number; missing: boolean; coat: number } | null = null;
  /** The second boat on the water: yours, while the first is the app's. */
  private yours: Boat | null = null;
  private ways: { you: Way; app: Way; path: Way } | null = null;
  private shot: Shot | null = null;
  private act = -1;
  private camWater = 0;
  private drawn = 0;
  /** Shares of the two searches that are on the water already: yours, the app's. */
  private laid = [0, 0];
  private laidFor: Pt | null = null;

  constructor(world: World, private readonly lent: Lent) {
    super(world);
    this.home = [lent.float.x, lent.float.y];
  }

  show(on: boolean): void {
    const { float, boat, daylight } = this.lent;
    float.on = false;
    [float.x, float.y] = this.home;
    if (on) {
      if (!this.yours) { this.yours = this.lent.second(); this.world.scene.add(this.yours.group); }
      this.was = { x: boat.x, y: boat.y, heading: boat.heading, fuel: boat.fuel, away: boat.away, size: boat.size, missing: boat.missing, coat: boat.coat };
      boat.fuel = 1;
      this.act = -1;
    } else if (this.was) {
      Object.assign(boat, this.was);
      this.was = null;
      this.yours!.group.visible = false;
      this.world.seaU.uChartAt.value.w = 0;
      this.world.fade = 1;
      daylight.set(daylight.morning(5), { x: 0, y: 0, alt: 2, pitch: 0 });
    }
  }

  protected override judged(): void {
    this.ways = { you: rounded(this.you!.track), app: rounded(this.round!.app.track), path: rounded(this.path) };
  }

  /** Scene km for one km of sea. */
  private get scale(): number { return this.shot ? this.shot.metres / 1000 / this.shot.wide : 0.002; }
  /** The place in the game's sea under a place of the drawn one. */
  sea(at: Pt | null): Pt | null { return at && !this.you ? [at[0] / this.scale, at[1] / this.scale] : null; }
  /** Where a place in the game's sea lies on the page, `h` metres above the water. */
  spot([x, y]: Pt, h = 0): { x: number; y: number } | null {
    const p = this.world.place(x * this.scale, y * this.scale, h).project(this.world.camera);
    return p.z > 1 || Math.abs(p.x) > 1.02 || Math.abs(p.y) > 1.02 ? null : { x: (p.x * 0.5 + 0.5) * innerWidth, y: (0.5 - p.y * 0.5) * innerHeight };
  }
  /** The specks fill the water of the picture that shows. */
  protected override framed(): Frame { const s = this.shot; return { at: s ? s.at : [0, 0], wide: s ? 1.25 * s.wide : 100, turn: 0, down: 62, side: 0 }; }
  protected override get square(): boolean { return true; }

  private az(): number { return this.lent.daylight.sunAz - (this.world.aspect < 1 ? 5 : 19) * RAD; }
  /** A picture that holds these places. What lies in the line of sight takes less width than what lies across it. */
  private hold(pts: readonly Pt[], least: number, o: Omit<Shot, 'at' | 'wide'>): Shot {
    const [s, c] = [Math.sin(this.az()), Math.cos(this.az())];
    const [across, away] = [pts.map(([x, y]) => x * c - y * s), pts.map(([x, y]) => x * s + y * c)];
    const span = (v: number[]): number => Math.max(...v) - Math.min(...v);
    const mid = (v: number[]): number => (Math.max(...v) + Math.min(...v)) / 2;
    const upright = this.world.aspect < 1;
    const wide = Math.max((upright ? 1.35 : 2.10) * span(across), (upright ? 0.8 : 1.80) * span(away), least);
    const [a, b] = [mid(across), mid(away)];
    return { at: [a * c + b * s, b * c - a * s], wide, ...o };
  }
  private shoot(act: number): Shot {
    const upright = this.world.aspect < 1;
    const k = upright ? 0.5 : 1;
    // Before the tap the picture is the same for every buoy: it must not give anything away.
    if (act === 0) return { at: [0, 0], wide: upright ? 64 : 100, metres: 170 * k, down: 17, raise: 3.5, side: 0.03, boat: 2.1 };
    if (act === 1) return this.hold(this.path, 5, { metres: 92 * k, down: 15.5, raise: 3, side: 0.07, boat: 1.7 });
    return this.hold([...this.ways!.you.pts, ...this.ways!.app.pts, this.round!.truth], 30, { metres: 190 * k, down: 18, raise: 4, side: upright ? 0 : 0.06, boat: 2.1 });
  }

  protected paint(p: Picture): void {
    const { world: w, round: r, you, since: s, plan, lent: { daylight, float, boat }, yours } = this;
    // Which picture, and how dark it is between two of them.
    const cuts = [DARK, AT.drifted + DARK, AT.cut];
    const act = !you ? 0 : cuts.filter((t) => s >= t).length;
    const end = act === 3;
    if (act !== this.act || !this.shot) {
      this.act = act;
      this.laidFor = null;
      if (!end) { this.shot = this.shoot(act); this.frame = this.framed(); this.scatter(); this.drawn = 0; this.laid = [0, 0]; this.surface.begin(this.shot.at, 1.9 * this.shot.wide); this.surface.clear(); }
    }
    w.fade = Math.min(smooth(0, 0.6, this.t), ...cuts.map((t) => you ? smooth(0, DARK, Math.abs(s - t)) : 1));
    const shot = this.shot!;
    const S = this.scale;
    const ways = this.ways;
    const cam = end ? this.beside(r!.truth, s - AT.cut) : viewOver([shot.at[0] * S, shot.at[1] * S], shot.metres / 1000, this.az() + 0.006 * Math.sin(this.time * 0.16), shot.down, 40, Math.max(0.62, w.aspect), shot.side, shot.raise);

    // The boats.
    const place = (b: Boat, [x, y]: Pt, heading: number, on: boolean): void => {
      b.away = !on;
      b.group.visible = on;
      b.size = shot.boat;
      [b.x, b.y, b.heading] = [x * S, y * S, heading];
      if (on) b.float(w.ocean, this.time);
    };
    let first: Pt = [0, 0], second: Pt = [0, 0];
    if (act < 2) {
      // Nobody steers it: it lies across its way and turns slowly.
      const q = act === 1 && ways ? along(ways.path, p.drift) : null;
      first = q ? q.at : [0, 0];
      boat.missing = true;
      boat.coat = 0;
      place(boat, first, this.az() + 1.25 + 0.7 * p.drift + 0.05 * Math.sin(this.time * 0.5), true);
      place(yours!, [0, 0], 0, false);
    } else {
      const [a, b] = [along(ways!.app, p.km[1] / TANK_KM), along(ways!.you, p.km[0] / TANK_KM)];
      [first, second] = [a.at, b.at];
      boat.missing = yours!.missing = false;
      boat.coat = 2;
      yours!.coat = 1;
      // Keep scaled hulls from clipping through each other at the start or when both converge on the buoy.
      const gap = 0.013 / S;
      const [dx, dy] = [second[0] - first[0], second[1] - first[1]];
      const dist = Math.hypot(dx, dy);
      if (dist < gap) {
        let [nx, ny] = dist > 1e-6 ? [dx / dist, dy / dist] : [Math.sin(b.heading) - Math.sin(a.heading), Math.cos(b.heading) - Math.cos(a.heading)];
        const nl = Math.hypot(nx, ny);
        [nx, ny] = nl > 1e-4 ? [nx / nl, ny / nl] : [Math.cos(a.heading), -Math.sin(a.heading)];
        const half = (gap - dist) * 0.5;
        first = [first[0] - nx * half, first[1] - ny * half];
        second = [second[0] + nx * half, second[1] + ny * half];
      }
      place(boat, first, a.heading, !end);
      place(yours!, second, b.heading, !end);
    }

    // What is drawn on the water, 25 times a second at most.
    if (!end && this.time - this.drawn > 1 / 26) {
      this.drawn = this.time;
      const f = this.surface;
      const metre = 1 / (1000 * S); // km of the game's sea under one metre of the drawn one
      f.begin(shot.at, 1.9 * shot.wide);
      const hour = r!.prepared.tStartH + this.hour();
      // A line of foam shows the last hours of its water: the same number of hours for all, so faster water draws longer lines.
      const [u0, v0] = sampleCurrentUv(r!.prepared, ...shot.at, hour);
      const back = Math.min(24, (0.085 * shot.wide) / Math.max(0.05, Math.hypot(u0, v0))) / 4;
      const [ex, ey, hx, hy] = [cam.x / S, cam.y / S, Math.sin(cam.heading), Math.cos(cam.heading)];
      const lines: { pts: Pt[]; on: number }[] = [];
      for (const k of this.specks) {
        if (k.on < 0.03) continue;
        let [x, y] = k.at;
        // Only what the camera sees, and a little beside it.
        const ahead = (x - ex) * hx + (y - ey) * hy;
        if (ahead < 0 || Math.abs((x - ex) * hy - (y - ey) * hx) > 0.8 * ahead + 0.1 * shot.wide) continue;
        const pts: Pt[] = [[x, y]];
        for (let i = 0; i < 4; i++) { const [u, v] = sampleCurrentUv(r!.prepared, x, y, hour); x -= u * back; y -= v * back; pts.push([x, y]); }
        lines.push({ pts, on: k.on });
      }
      f.threads(lines, 0.92 * p.water, 0.62 * metre);
      if (act === 0) {
        // The place under the pointer: drawn anew only when it moves.
        const c = plan?.centre ?? null;
        if (c?.[0] !== this.laidFor?.[0] || c?.[1] !== this.laidFor?.[1]) { f.clear(); this.laidFor = c; if (plan) f.searched(rounded(plan.track), 0, 1, 'g', 0.8 * metre); }
        f.lay();
      }
      if (act === 1 && ways) f.trail(ways.path, p.drift, 1, 2.6 * metre);
      if (act === 2 && ways) {
        f.trail(ways.path, 1, 0.5, 1.1 * metre);
        const now = [p.km[0] / TANK_KM, p.km[1] / TANK_KM];
        if (now[0] < this.laid[0]) { f.clear(); this.laid = [0, 0]; }
        f.searched(ways.you, this.laid[0], now[0], 'g', 1.7 * metre);
        f.searched(ways.app, this.laid[1], now[1], 'b', 1.7 * metre);
        this.laid = now;
        f.lay();
        f.churn(second, 3.4 * shot.boat * metre, 0.8);
      }
      f.churn(first, 3.4 * shot.boat * metre, act === 1 ? 1 : 0.8);
      f.end();
    }
    w.seaU.uChart.value = this.surface.texture;
    (w.seaU.uChartAt.value as THREE.Vector4).set((shot.at[0] * S - cam.x) * 1000, -(shot.at[1] * S - cam.y) * 1000, 1 / (this.surface.span * S * 1000), end ? 0 : 1);

    float.on = end;
    [float.x, float.y] = r!.truth;
    if (end) float.float(w.ocean, this.time, this.dt);
    daylight.set(daylight.morning(end ? SUN.buoy : SUN.game), cam);
    w.look(cam);
    if (yours!.group.visible) {
      yours!.place(w.place(yours!.x, yours!.y));
      yours!.renderShadow(w.renderer, w.sun.value);
    }
    const points: [Point, Point] = [{ x: 0, y: 0, gain: 0, size: 1 }, { x: 0, y: 0, gain: 0, size: 1 }];
    if (act === 2 && p.truth > 0) {
      const q = w.place(r!.truth[0] * S, r!.truth[1] * S, 0.5).project(w.camera);
      points[0] = { x: q.x * 0.5 + 0.5, y: q.y * 0.5 + 0.5, gain: 1.4 * p.truth * w.fade, size: 1.5 };
    }
    w.render({
      low: cam, high: cam, mix: 0, points,
      light: { glow: 0, lamp: [0, 0], lampI: 0, boat: [0, 0], boatI: 0, own: 0, pool: [0, 0], cut: [0, 0], dawn: 0, sunrise: 0, gap: [0, 0, 0, 0], gapSize: [6000, 9000] },
    }, this.time);
    w.look(cam);

    // The names: each stands over its boat, with a thin line down to it.
    const mast = 1.5 * shot.boat;
    this.pins = [
      { name: 'Drifting', at: act === 1 && s > AT.drift ? this.spot(first, mast) : null },
      { name: 'Your boat', at: act === 2 ? this.spot(second, mast) : null },
      { name: 'The app\u2019s boat', at: act === 2 ? this.spot(first, mast) : null },
      { name: 'Last seen', at: act < 3 && s < AT.truth ? this.spot([0, 0], act === 0 ? mast : 0) : null },
      { name: 'The buoy', at: act === 2 && p.truth > 0.2 ? this.spot(r!.truth, 0) : null, below: true },
      { name: plan ? this.cost(plan.centre) : '', at: plan && act === 0 ? this.spot(plan.centre, 0) : null, tank: plan ? Math.min(1, Math.hypot(...plan.centre) / TANK_KM) : 0 },
    ];
  }

  /** On the water, a few metres from the buoy, moving in slowly: the last picture of the film, for this buoy. */
  private beside([tx, ty]: Pt, t: number): View {
    const { ocean } = this.world;
    const look = (this.lent.beside + 0.3 * Math.min(t, 40)) * RAD;
    const phone = smooth(0.9, 0.6, this.world.aspect);
    const r = lerp(3.1, 1.75, smooth(0, 14, t)) / 1000;
    const [x, y] = [tx - Math.sin(look) * r, ty - Math.cos(look) * r];
    const h = Math.max(...[0, 0.9, -0.3].map((m) => ocean.heightAt(x * 1000 + Math.sin(look) * m, -y * 1000 - Math.cos(look) * m, this.time, 700)));
    this.camWater = Math.abs(h - this.camWater) > 3 || t < 0.1 ? h : this.camWater + (h - this.camWater) * (1 - Math.exp(-3 * this.dt));
    const alt = Math.max(this.camWater, h - 0.35) + lerp(0.62, 0.46, smooth(0, 14, t)) + 0.12 * phone;
    const at = Math.atan2(ocean.heightAt(tx * 1000, -ty * 1000, this.time) - alt, r * 1000) / RAD;
    const [mid, half] = [-1, lerp(11, 12.5, phone)];
    const seen = mid + half * Math.tanh((at + 3.6 + 3 * phone - mid) / half);
    return { x, y, alt, heading: look - 6.5 * RAD, pitch: (at - seen) * RAD, roll: 0, fov: 40 };
  }
}
