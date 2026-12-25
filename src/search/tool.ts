// The working tool on the same dark sea: where the missing one may be by now, and the way for one boat and one tank.
import * as THREE from 'three';
import type { Pt } from '../model/track.ts';
import { latlonToXyKm } from '../model/geo.ts';
import { Coast } from '../render/coast.ts';
import { Track } from '../render/marks.ts';
import { viewOver } from '../render/view.ts';
import type { World } from '../render/world.ts';
import { clamp, lerp, smooth } from '../story/curves.ts';
import { crossesLand, landNear, readLand, type Ring } from './land.ts';
import { runsFor, nothingThere, plan, type Ask, type Plan } from './plan.ts';
import type { Runs } from './drifting.ts';
import type { Sea } from './sea.ts';

const N = 144;
const COLD = new THREE.Vector3(0.62, 0.84, 1.0);
/** Seconds: the drift, the way out, the pattern, the way home, then rest. */
export const DRIFT_S = 4.2;
const OUT_S = 2.4;
const PATTERN_S = 4.2;
const HOME_S = 0.7;
export const REST = DRIFT_S + OUT_S + PATTERN_S + HOME_S;
const RADIUS = 300; // km of coast to draw

export interface Search { ask: Ask; plan: Plan; land: boolean }

export class Tool {
  t = 0;
  calm = false;
  /** Every search so far, the newest last. */
  done: Search[] = [];
  runs: Runs | null = null;
  readonly rings: Ring[];
  private readonly out: Track;
  private readonly pattern: Track;
  private readonly home: Track;
  private readonly coast: Coast;
  private readonly field: THREE.DataTexture;
  private readonly none = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  private readonly at = new THREE.Vector4();
  private key = '';
  private time = 0;

  constructor(readonly world: World, land: ArrayBuffer) {
    this.rings = readLand(land);
    const line = (): Track => { const t = new Track(world.origin, world.res, COLD); world.marks.add(t.mesh); t.u.uAlpha.value = 0.9; return t; };
    [this.out, this.pattern, this.home] = [line(), line(), line()];
    this.coast = new Coast(world.origin);
    world.marks.add(this.coast.mesh);
    this.field = new THREE.DataTexture(new Uint16Array(N * N), N, N, THREE.RedFormat, THREE.HalfFloatType);
    this.field.minFilter = this.field.magFilter = THREE.LinearFilter;
    this.none.needsUpdate = true;
    this.show(false);
  }

  get now(): Search | null { return this.done.at(-1) ?? null; }
  get resting(): boolean { return this.t >= REST; }
  skip(): void { this.t = Math.max(this.t, REST); }
  show(on: boolean): void { for (const m of [this.out.mesh, this.pattern.mesh, this.home.mesh, this.coast.mesh]) m.visible = on; }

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
    this.out.set(way.slice(0, arrive + 1));
    this.pattern.set(way.slice(arrive));
    this.home.set([way[way.length - 1], way[0]]);
    this.coast.set(landNear(this.rings, last.lat, last.lon, RADIUS), RADIUS);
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
  private count(h: number): void {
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
    const d = this.field.image.data as unknown as Uint16Array;
    for (let i = 0; i < a.length; i++) d[i] = THREE.DataUtils.toHalfFloat(a[i] / top);
    this.field.needsUpdate = true;
    this.at.set(mean[0], mean[1], 1 / (2 * half), 1);
  }

  step(dt: number, draw = true): void {
    this.t += this.calm ? dt * 3 : dt;
    this.time += dt;
    const s = this.now;
    if (!draw || !s) return;
    const w = this.world;
    const p = s.plan;
    // At rest the picture stands at the end of the pattern, before the way home.
    const h = Math.min(this.hour(), p.endH);
    const key = h.toFixed(2);
    if (key !== this.key) { this.key = key; this.count(h); }

    // How far the boat has come.
    const now = this.hour();
    const part = (t: Track, from: number, to: number): void => { t.u.uTo.value = t.length * clamp((now - from) / Math.max(to - from, 1e-6)); t.u.uWidth.value = Math.max(1.4, (2.4 * w.renderHeight) / 1080); };
    part(this.out, p.leaveH, p.arriveH);
    part(this.pattern, p.arriveH, p.endH);
    part(this.home, p.endH, p.homeH);
    if (this.t < DRIFT_S) this.out.u.uTo.value = 0;
    this.out.u.uAlpha.value = 0.55;
    this.home.u.uAlpha.value = 0.28;

    // First harbour, last seen and drift in one picture. Then the camera goes with the boat, until the pattern fills it.
    const reach = Math.min((0.5 / this.at.z / 4.4) * 1.7, 60);
    const { mean } = this.runs!.spread(p.endH);
    const way = p.boat.map(([, x, y]): Pt => [x, y]);
    const round: Pt[] = [[mean[0] - reach, mean[1] - reach], [mean[0] + reach, mean[1] + reach]];
    const far = this.frame([[0, 0], this.harbour(), ...way, ...round]);
    const near = this.frame([...way.slice(p.boat.findIndex((b) => b[0] >= p.arriveH - 1e-6)), ...round]);
    const s1 = this.calm ? 1 : smooth(DRIFT_S + 0.5, DRIFT_S + OUT_S + 1.4, this.t);
    const upright = w.camera.aspect < 1;
    const wide = Math.exp(lerp(Math.log(far.wide), Math.log(near.wide), s1));
    // The point that stays put while the picture closes in lies on the line between the two middles.
    const f = Math.abs(far.wide - near.wide) < 1e-6 ? s1 : (far.wide - wide) / (far.wide - near.wide);
    const mid: Pt = [lerp(far.mid[0], near.mid[0], f), lerp(far.mid[1], near.mid[1], f)];
    const view = viewOver(mid, wide, 0, lerp(66, 58, s1), 28, Math.max(0.62, w.camera.aspect), upright ? 0 : 0.19);
    w.above.u.uDrift.value = this.field;
    (w.above.u.uDriftAt.value as THREE.Vector4).copy(this.at);
    w.above.u.uSearched.value = this.none;
    w.look(view);
    const out = p.boat.find((b) => b[0] >= Math.min(now, p.endH)) ?? p.boat[p.boat.length - 1];
    const back = clamp((now - p.endH) / (p.homeH - p.endH));
    const H = this.harbour();
    const boat: Pt = back > 0 ? [lerp(out[1], H[0], back), lerp(out[2], H[1], back)] : this.t < DRIFT_S ? H : this.between(now);
    const q = w.place(...boat).project(w.camera);
    w.fade = 1;
    w.render({
      low: view, high: view, mix: 1, points: [{ x: 0, y: 0, gain: 0, size: 1 }, { x: q.x * 0.5 + 0.5, y: q.y * 0.5 + 0.5, gain: this.resting ? 0 : 1, size: 1 }],
      light: { glow: 1.25 * smooth(0, 1.2, this.t), lamp: [0, 0], lampI: 0, boat: [0, 0], boatI: 0, own: 0.4, pool: mid, cut: [0, 0], dawn: 0, sunrise: 0, gap: [0, 0, 0, 0], gapSize: [6000, 9000] },
    }, this.time);
  }

  /** Middle and width of a picture that holds these points beside the words (below them on a phone). */
  private frame(pts: readonly Pt[]): { mid: Pt; wide: number } {
    const { aspect } = this.world.camera;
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
