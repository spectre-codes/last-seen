// The film as a list of shots: open water, the bow, the can; up over the search; the empty can; the other boat for a
// whole day; the same light from above; the app's search; and down to what was really there.
import * as THREE from 'three';
import type { Boat } from '../render/boat.ts';
import type { Buoy } from '../render/buoy.ts';
import type { Beacon, FewRuns, Glow, Strips, Track } from '../render/marks.ts';
import type { View, World } from '../render/world.ts';
import { BOAT_META } from '../render/boat.ts';
import { TANK_KM, smoothDrawn, truncatePolyline, type Pt, type RoutePt } from '../model/track.ts';
import { judge, lastSeenSquare, type Answer, type Verdict } from './answer.ts';
import { clamp, curve, ease, lerp, lerpAngle, ramp, smooth } from './curves.ts';
import type { Evening } from './light.ts';
import type { Beat, Reveal } from './reveal.ts';

const RAD = Math.PI / 180;
export type Phase = 'opening' | 'rise' | 'plan' | 'run' | 'dead' | 'lost' | 'above' | 'dive' | 'end';

interface Cam { x: number; y: number; alt: number; heading: number; pitch: number; roll: number; fov: number }

/** Blends two cameras. Height moves by ratio, so 2 m to 50 km feels like one steady climb. */
function between(a: Cam, b: Cam, t: number, tGround = t): Cam {
  return {
    x: lerp(a.x, b.x, tGround), y: lerp(a.y, b.y, tGround),
    alt: Math.exp(lerp(Math.log(a.alt), Math.log(b.alt), t)),
    heading: lerpAngle(a.heading, b.heading, t), pitch: lerp(a.pitch, b.pitch, t), roll: lerp(a.roll, b.roll, t), fov: lerp(a.fov, b.fov, t),
  };
}

export interface Parts {
  world: World; boat: Boat; float: Buoy; evening: Evening; answer: Answer; reveal: Reveal;
  judge: Track; planned: Track; app: Track; half: Track; lead: Track; few: FewRuns; glow: Glow; strips: Strips;
  boatLight: Beacon; lastSeen: Beacon; lamp: Beacon; appLight: Beacon; buoy: Beacon;
}

/** What the page (text, sound) needs to know each frame. */
export interface Status {
  phase: Phase; t: number; fuelKm: number; plannedKm: number; beat: Beat | null; alt: number; engine: number; boatPitch: number;
  /** Hours the missing boat has been adrift, in its own shot. */
  hours: number;
  buoyLit: boolean; mine: Verdict | null; skipped: boolean;
  /** The visitor is drawing a search of their own. */
  own: boolean;
  /** Height of the Sun, degrees. */
  sunAlt: number;
  /** Seconds since the last frame. */
  dt: number;
}

/** The three shots of the opening start at these seconds. */
export const SHOTS = [0, 3, 6] as const;
/** The way your boat points: the low Sun stands off its port bow. */
const BOW = 285 * RAD;
/** The way every view from above faces: the drift runs from left to right, with the Sun from the side. */
const LOOK = -22 * RAD;
const SEARCH_ALT = 25_000;
const RISE_S = 5.4;
/** Height of the Sun, degrees: opening and search, the empty can, everything from above, the end. */
const SUN = { search: 5.4, dead: -1.2, above: 13, end: 6.2 };

/** Heights against seconds. Slow while the boat can still be seen as a boat, then a steady gain, then a soft stop. */
const lift = (keys: readonly (readonly [number, number])[]): ((t: number) => number) => curve(keys.map(([t, m]) => [t, Math.log(m)]));
const riseAlt = lift([[0, 1.9], [1.0, 3.2], [2.3, 14], [3.3, 130], [4.2, 1_900], [4.9, 12_000], [RISE_S + 0.3, SEARCH_ALT]]);

/** The missing boat's day: hours adrift against seconds. The night takes under three seconds. */
const LOST = { dusk: 1.7, day: 12.3, push: 12.4, end: 14.0 } as const;
const lostHours = curve([[0, 0], [1.6, 0.28], [3.1, 1.45], [5.9, 11.1], [7.5, 12.7], [10.9, 22.6], [LOST.day, 24]]);
const DIVE_S = 3.5;

/** Where the diesel can stands on the page while the app searches: shares of the page, from the bottom left. */
export function canPlace(aspect: number): { x: number; y: number; w: number; h: number } {
  const h = aspect < 1 ? 0.09 : 0.17;
  return { x: aspect < 1 ? 0.05 : 0.036, y: aspect < 1 ? 0.64 : 0.575, w: (h * 0.86) / aspect, h };
}

const aspect = (w: World): number => w.camera.aspect;

export class Story {
  phase: Phase = 'opening';
  t = 0;
  time = 60;
  calm = false;
  skipped = false;
  drawing = false;
  own = false;
  mine: Verdict | null = null;
  /** The route as it was given, and as it is sailed, drawn and judged: hand-drawn corners are rounded. */
  private given: RoutePt[] = [[0, 0]];
  private path: Pt[] = [[0, 0]];
  private plannedKm = 0;
  private run = 0;
  private speed = 0;
  private dt = 0;
  private from: Cam;
  private cam: Cam;
  private wake = 0.12;
  private headPitch = 0;
  private headRoll = 0;
  private camWater = 0;
  private engine = 1;
  private fadeTo: (() => void) | null = null;
  private fadeT = 0;
  /** What the search view is centred on, km. It follows the route when it nears the edge of the screen. */
  private pan: Pt = [0, 0];
  private readonly lostStart: number;
  private readonly flare: THREE.Vector4;

  constructor(private readonly p: Parts) {
    p.app.set(p.answer.plan);
    p.lead.set(p.answer.drift);
    p.boat.heading = BOW;
    (p.buoy.u.uAt.value as THREE.Vector2).set(...p.answer.truth);
    [p.float.x, p.float.y] = p.answer.truth;
    // The missing boat's day ends at the hour of the search, so it begins exactly 24 hours before it.
    this.lostStart = p.evening.date(SUN.search - 1).getTime() - 24 * 3.6e6;
    this.flare = p.world.grade.final.u.uFlare.value as THREE.Vector4;
    this.cam = this.from = { x: 0, y: 0, alt: 2, heading: BOW, pitch: 0, roll: 0, fov: 50 };
  }

  // ------------------------------------------------------------ what the visitor can do
  /** The obvious answer: spend the tank on a square around the last seen point. */
  search(): void {
    if (this.phase !== 'opening') return;
    this.p.boat.away = false;
    this.setPath(lastSeenSquare());
    if (this.calm) this.cut(() => this.go('run'));
    else this.go('rise');
  }

  /** Adds a point to the route. Everything after the last drop of diesel is cut off. */
  steer(x: number, y: number, minStep = 0.35, soft = true): void {
    if (this.phase !== 'plan') return;
    const last = this.given.at(-1)!;
    if (this.plannedKm >= TANK_KM - 1e-6 || Math.hypot(x - last[0], y - last[1]) < minStep) return;
    this.setPath([...this.given, [x, y, soft]]);
  }

  /** Keyboard steering: one 2 km leg, up being away from you. */
  nudge(right: number, away: number): void {
    const last = this.given.at(-1)!;
    const [f, r] = [Math.sin(LOOK), Math.cos(LOOK)];
    this.steer(last[0] + 2 * (away * f + right * r), last[1] + 2 * (away * r - right * f), 0.1, false);
  }

  get boatAt(): { x: number; y: number } { return this.p.boat; }

  skip(): void {
    if (this.phase === 'end') return;
    if (this.phase === 'above' || this.phase === 'dive') return this.cut(() => this.go('end'));
    this.cut(() => {
      this.skipped = this.path.length < 2;
      if (!this.skipped) {
        this.run = this.plannedKm;
        this.mine = judge(this.path, this.p.answer.truth);
      }
      this.engine = 0;
      this.go('above');
    });
  }

  /** The visitor draws a search of their own. */
  again(): void {
    this.cut(() => {
      this.own = true;
      this.run = this.speed = 0;
      this.engine = 1;
      this.mine = null;
      this.skipped = false;
      this.pan = [0, 0];
      this.setPath([[0, 0]]);
      this.p.boat.x = this.p.boat.y = 0;
      this.go('plan');
    });
  }

  // ------------------------------------------------------------ the clockwork
  private cut(f: () => void): void {
    if (this.fadeTo) return;
    this.fadeTo = f;
    this.fadeT = 0;
  }

  private go(phase: Phase): void {
    this.from = this.cam;
    this.phase = phase;
    this.t = 0;
    const { boat } = this.p;
    boat.missing = phase === 'lost';
    boat.away = phase === 'above' || phase === 'dive' || phase === 'end';
    if (phase === 'lost') [boat.x, boat.y, boat.heading] = [0.4, 0.2, 205 * RAD];
    if (phase === 'dead') boat.heading = BOW;
  }

  private setPath(pts: RoutePt[]): void {
    this.given = pts;
    this.path = pts.length > 1 ? truncatePolyline(smoothDrawn(pts), TANK_KM) : [[0, 0]];
    this.p.judge.set(this.path);
    this.p.planned.set(this.path);
    this.plannedKm = this.p.judge.length;
  }

  status(): Status {
    return {
      phase: this.phase, t: this.t, fuelKm: TANK_KM - this.run, plannedKm: this.plannedKm, beat: this.beat, alt: this.cam.alt,
      engine: this.engine, boatPitch: this.p.boat.pose.pitch, hours: this.phase === 'lost' ? lostHours(this.t) : 0,
      buoyLit: (this.beat?.marker ?? 0) > 0, mine: this.mine, skipped: this.skipped, own: this.own, sunAlt: this.p.world.sunAlt, dt: this.dt,
    };
  }

  /** What the answer is showing right now, or null before it starts. */
  get beat(): Beat | null {
    return this.phase === 'above' ? this.p.reveal.beat(this.t) : this.phase === 'dive' || this.phase === 'end' ? this.p.reveal.beat(1e3) : null;
  }

  private date(): Date {
    const { evening } = this.p;
    switch (this.phase) {
      case 'lost': return new Date(this.lostStart + lostHours(this.t) * 3.6e6);
      case 'dead': return evening.date(SUN.dead - 0.16 * this.t);
      case 'above': return evening.date(SUN.above);
      case 'dive': return evening.date(lerp(SUN.above, SUN.end, ease(this.t / DIVE_S)));
      case 'end': return evening.date(SUN.end - 0.004 * Math.min(this.t, 200));
      case 'opening': return evening.date(SUN.search);
      default: return evening.date(lerp(SUN.search, 9, smooth(Math.log(300), Math.log(9_000), Math.log(this.cam.alt))));
    }
  }

  /** Moves the story on by dt seconds. With draw off nothing is rendered, for scripted fast-forwards. */
  step(dt: number, draw = true): void {
    dt = this.dt = Math.min(dt, 0.1);
    this.time += dt;
    this.t += dt;
    const { world: w, boat, float } = this.p;

    if (this.fadeTo) {
      this.fadeT += dt / 0.45;
      if (this.fadeT >= 1) {
        const f = this.fadeTo;
        this.fadeTo = null;
        f();
      }
    } else this.fadeT = Math.max(0, this.fadeT - dt / 0.7);

    // On to the next shot.
    if (this.phase === 'rise' && this.t >= RISE_S) this.go('run');
    if (this.phase === 'dead' && this.t >= 5.0) this.go(this.own ? 'above' : 'lost');
    if (this.phase === 'lost' && this.t >= LOST.end) this.go('above');
    if (this.phase === 'above' && this.t >= this.p.reveal.at.dive) this.calm ? this.cut(() => this.go('end')) : this.go('dive');
    if (this.phase === 'dive' && this.t >= DIVE_S) this.go('end');
    this.sail(dt);
    if (this.phase === 'opening') boat.away = this.t < SHOTS[1];

    boat.fuel = 1 - this.run / TANK_KM;
    boat.float(w.ocean, this.time);
    float.on = this.phase === 'dive' || this.phase === 'end';
    if (float.on) float.float(w.ocean, this.time, dt);
    this.cam = this.camera(dt);

    if (!draw) return;
    this.p.evening.set(this.date(), this.cam);
    w.fade = 1 - ease(this.fadeT);
    this.openSky();
    const v: View = this.cam;
    w.look(v);
    this.marks();
    this.lampFlare();
    this.p.strips.update(w.renderer);
    w.render(v, this.time);
  }

  /** Moves the boat along its route. */
  private sail(dt: number): void {
    const { boat, judge: track } = this.p;
    const moving = this.phase === 'plan' || this.phase === 'run' || (this.phase === 'rise' && this.t > 3.7);
    const left = this.plannedKm - this.run;
    if (moving && left > 0) {
      const cruise = this.own ? 12 : 15.5;
      const want = this.phase === 'rise' ? cruise * 0.8 : Math.min(cruise, this.plannedKm >= TANK_KM - 1e-3 ? cruise : left * 3 + 0.0006);
      this.speed += (want - this.speed) * clamp(dt * 3);
      this.run = Math.min(this.plannedKm, this.run + this.speed * dt);
      const at = track.at(this.run);
      [boat.x, boat.y, boat.heading] = [at.x, at.y, at.heading];
      if (this.run >= TANK_KM - 1e-3) {
        this.run = this.plannedKm;
        this.mine = judge(this.path, this.p.answer.truth);
        this.go('dead');
      }
    }
    if (this.phase === 'plan') {
      const head = this.path.at(-1)!;
      const d = Math.hypot(head[0] - this.pan[0], head[1] - this.pan[1]);
      const k = d > 12 ? (1 - 12 / d) * clamp(dt * 0.9) : 0;
      this.pan = [lerp(this.pan[0], head[0], k), lerp(this.pan[1], head[1], k)];
    }
    if (this.phase === 'lost') {
      // The real buoy's mean speed and bearing over the 24 hours, at true speed under a day that runs fast.
      const [tx, ty] = this.p.answer.truth;
      const mps = 1 / (this.p.answer.hours * 3600);
      boat.x += tx * mps * dt;
      boat.y += ty * mps * dt;
      boat.heading += 7.5 * RAD * dt;
    }
    // The engine coughs on the last drops, catches once, and stops.
    if (this.phase === 'dead') this.engine = this.t < 0.95 ? (Math.sin(this.t * 21) > 0.1 ? 0.75 : 0.1) : 0;
    const wake = this.phase === 'opening' || this.phase === 'rise' ? 0.14 : this.phase === 'dead' ? 0.25 * Math.exp(-this.t) : this.phase === 'lost' ? 0.05 : 0.4;
    this.wake += (wake - this.wake) * clamp(dt * 2);
    this.p.world.seaU.uWake.value = this.wake;
  }

  // ------------------------------------------------------------ cameras
  /** Height of the water under a camera, followed a little late so that it rides over the waves. */
  private water(x: number, y: number, dt: number, k = 1.6, heading?: number): number {
    const at = (m: number): number => this.p.world.ocean.heightAt(x * 1000 + Math.sin(heading ?? 0) * m, -y * 1000 - Math.cos(heading ?? 0) * m, this.time, heading === undefined ? 220 : 700);
    // Close to the water the next crest in front counts too, or the picture is all wave.
    const h = heading === undefined ? at(0) : Math.max(at(0), at(0.9), at(-0.3));
    if (this.t < 0.05 || Math.abs(h - this.camWater) > 3) this.camWater = h;
    this.camWater += (h - this.camWater) * clamp(dt * k);
    return Math.max(this.camWater, h - 0.35);
  }

  /** A camera given in the boat's own axes (+x port, +y up, +z bow), metres. */
  private aboard(eye: readonly [number, number, number], at: readonly [number, number, number], fov: number): Cam {
    const { boat } = this.p;
    const m = boat.place(new THREE.Vector3());
    const e = new THREE.Vector3(...eye).applyMatrix4(m);
    const d = new THREE.Vector3(...at).applyMatrix4(m).sub(e).normalize();
    return { x: boat.x + e.x / 1000, y: boat.y - e.z / 1000, alt: Math.max(0.4, e.y), heading: Math.atan2(d.x, -d.z), pitch: Math.asin(d.y), roll: -boat.pose.roll * 0.35, fov };
  }

  /** From the seat in the stern, out over the bow. */
  private seat(dt: number, look: number, fov = 54): Cam {
    const { boat } = this.p;
    const m = boat.place(new THREE.Vector3());
    const e = new THREE.Vector3(0.05, 1.04, -1.78).applyMatrix4(m);
    // A head on a neck: follows the boat about half, and late.
    const k = clamp(dt * 3.2);
    this.headPitch += (boat.pose.pitch * 0.42 - this.headPitch) * k;
    this.headRoll += (-boat.pose.roll * 0.45 - this.headRoll) * k;
    const calm = this.calm ? 0.25 : 1;
    const t = this.time;
    const drift = 0.006 * Math.sin(t * 0.43) + 0.004 * Math.sin(t * 0.91 + 1);
    return {
      x: boat.x + e.x / 1000, y: boat.y - e.z / 1000, alt: Math.max(0.6, e.y),
      heading: boat.heading + (drift - 0.012) * calm, pitch: look * RAD + (this.headPitch + 0.004 * Math.sin(t * 0.7)) * calm, roll: this.headRoll * calm, fov,
    };
  }

  /** Close on the can, which stands to the right so that the words have the left. */
  private atCan(t: number): Cam {
    const { can } = BOAT_META;
    const k = this.calm ? 0 : t;
    return this.aboard([can.x + 0.30 - 0.010 * k, can.y + 0.47 - 0.008 * k, can.z - 1.02 + 0.022 * k], [can.x + 0.235, can.y + 0.185, can.z], 42);
  }

  /** A camera that sees `at` (km) with `wide` km across the picture, `down` degrees below level. */
  private over(at: Pt, wide: number, heading: number, down: number, fov = 45, side = 0, raise = 0): Cam {
    // A phone held upright sees less to the sides, so everything is framed from further out.
    const a = Math.max(0.62, aspect(this.p.world));
    const far = wide / (2 * Math.tan((fov * RAD) / 2) * a);
    const d = far * Math.cos(down * RAD);
    const s = side * wide;
    return {
      x: at[0] - Math.sin(heading) * d - Math.cos(heading) * s, y: at[1] - Math.cos(heading) * d + Math.sin(heading) * s,
      alt: far * Math.sin(down * RAD) * 1000, heading, pitch: (raise - down) * RAD, roll: 0, fov,
    };
  }

  /** The same, given a height in metres instead of a width. */
  private overAt(at: Pt, alt: number, heading: number, down: number, fov: number, raise = 0): Cam {
    const d = alt / 1000 / Math.tan(down * RAD);
    return { x: at[0] - Math.sin(heading) * d, y: at[1] - Math.cos(heading) * d, alt, heading, pitch: (raise - down) * RAD, roll: 0, fov };
  }

  private camera(dt: number): Cam {
    const { boat } = this.p;
    const t = this.t;
    switch (this.phase) {
      case 'opening': {
        if (t < SHOTS[1]) {
          // Low over open water, moving forward, the Sun just left of the way ahead.
          const heading = 259 * RAD;
          const go = (this.calm ? 0 : 7.5 * t + 0.5 * t * t) / 1000;
          const [x, y] = [0.9 + Math.sin(heading) * go, 0.55 + Math.cos(heading) * go];
          return { x, y, alt: this.water(x, y, dt, 2.2) + 1.15, heading: heading + 0.01 * t, pitch: -3.4 * RAD, roll: 0.012 * Math.sin(t * 1.3), fov: 52 };
        }
        return t < SHOTS[2] ? this.seat(dt, lerp(-6, -8, ramp(SHOTS[1], SHOTS[2], t))) : this.atCan(Math.min(t - SHOTS[2], 9));
      }
      case 'rise': {
        // Straight up and back, with the boat in the middle of the picture all the way.
        const la = riseAlt(t);
        const d = smooth(Math.log(12), Math.log(16_000), la);
        const h = lerpAngle(BOW, LOOK, smooth(1.2, RISE_S, t));
        const cam = this.overAt([boat.x * (1 - d), boat.y * (1 - d)], Math.exp(la), h, lerp(19, 52, d), lerp(52, 45, d), lerp(8, 0, d));
        return between(this.from, cam, smooth(0.1, 2.0, t));
      }
      case 'run': case 'plan': {
        const at: Pt = this.own ? this.pan : [0, 0];
        const glide = this.calm ? 0 : t;
        const cam = this.over(at, this.own ? 62 : 45 - 0.25 * glide, LOOK + 0.010 * glide, 52 + 0.35 * glide, 45, 0.02);
        return this.phase === 'run' && this.from.alt > 2000 ? between(this.from, cam, smooth(0, 1.6, t)) : cam;
      }
      case 'dead': {
        const up = this.calm ? 0 : smooth(1.7, 3.6, t);
        return up <= 0 ? this.atCan(t + 3) : between(this.atCan(t + 3), this.seat(dt, 2.5, 50), up);
      }
      case 'lost': return this.lost(t, dt);
      case 'above': return this.above(t);
      case 'dive': return this.dive(t, dt);
      case 'end': return this.beside(t + DIVE_S, dt);
    }
  }

  /** One shot for the missing boat's whole day: round it at water level, from the sunset side to the dawn side. */
  private lost(t: number, dt: number): Cam {
    const { boat } = this.p;
    const s = this.calm ? 0.5 : 1;
    // Bearing the camera looks along. Sunset is at 247 degrees, sunrise at 114.
    const look = lerp(228, 134, smooth(0.4, 8.2, t) * s) - 10 * smooth(7.4, 13, t) * s;
    const r = lerp(9.4, 8.2, smooth(0, 11, t)) / 1000;
    const x = boat.x - Math.sin(look * RAD) * r;
    const y = boat.y - Math.cos(look * RAD) * r;
    const wide: Cam = { x, y, alt: this.water(x, y, dt) + 0.78, heading: look * RAD - 7 * RAD, pitch: 1.6 * RAD, roll: 0.010 * Math.sin(this.time * 0.8), fov: 43 };
    const push = this.calm ? 0 : ease(ramp(LOST.push - 0.5, LOST.end, t));
    if (push <= 0) return wide;
    // Into the lamp.
    const l = new THREE.Vector3(...(BOAT_META.light as [number, number, number])).applyMatrix4(boat.place(new THREE.Vector3()));
    const lx = boat.x + l.x / 1000;
    const ly = boat.y - l.z / 1000;
    const bearing = Math.atan2(lx - x, ly - y);
    const near: Cam = { x: lx - Math.sin(bearing) * 0.00055, y: ly - Math.cos(bearing) * 0.00055, alt: l.y + 0.02, heading: bearing, pitch: -0.03, roll: 0, fov: 40 };
    const c = between(wide, near, push);
    // Turn to the lamp before arriving at it.
    const aim = smooth(0, 0.45, push);
    return { ...c, heading: lerpAngle(wide.heading, bearing, aim), pitch: lerp(wide.pitch, Math.atan2(l.y - c.alt, Math.hypot(lx - c.x, ly - c.y) * 1000), aim) };
  }

  private above(t: number): Cam {
    const { answer, reveal } = this.p;
    const { at } = reveal;
    const P = answer.predicted;
    const D = Math.max(answer.legKm, 24);
    const k = this.calm ? at.line : t;
    const mid = smooth(at.drift, at.grown + 0.4, k);
    const near = smooth(at.app - 0.6, at.app + 1.6, t);
    const last = smooth(at.stop - 0.6, at.marker + 0.9, t);
    const wide = lerp(lerp(lerp(D * 1.05, D * 1.72, mid) - 0.9 * Math.max(0, k - at.grown), D * 0.86, near), D * 0.52, last);
    // While the app searches, the picture travels with its boat.
    const boat = this.wayPoint(reveal.beat(t).appKm);
    let f: Pt = [P[0] * lerp(0.16, 0.54, mid), P[1] * lerp(0.16, 0.54, mid)];
    f = [lerp(f[0], boat[0], near), lerp(f[1], boat[1], near)];
    f = [lerp(f[0], answer.truth[0], last), lerp(f[1], answer.truth[1], last)];
    const down = lerp(lerp(lerp(27, 43, mid), 38, near), 44, last);
    return this.over(f, wide, LOOK + lerp(-0.20, 0.0, mid) + 0.014 * Math.max(0, k - at.grown), down, 45, lerp(0.05, 0.02, near));
  }

  /** Where the app's boat is, averaged over the last few km so that its turns do not shake the picture. */
  private wayPoint(km: number): Pt {
    let [x, y] = [0, 0];
    for (let i = 0; i < 9; i++) {
      const a = this.p.app.at(Math.max(0, km - i * 1.5 + 2));
      x += a.x / 9;
      y += a.y / 9;
    }
    return [x, y];
  }

  /** One falling move from the sky to the water at the real position. */
  private dive(t: number, dt: number): Cam {
    const { truth } = this.p.answer;
    const k = ramp(0, DIVE_S, t);
    const la = lerp(Math.log(this.from.alt), Math.log(1.2), 1 - (1 - k) ** 1.7 * (1 + 0.7 * k));
    const s = smooth(Math.log(9_000), Math.log(4), la);
    const end = this.beside(t, dt);
    const down = lerp(-this.from.pitch / RAD, 15, s);
    const cam = this.overAt(truth, Math.exp(la), lerpAngle(this.from.heading, end.heading, smooth(0.1, 0.95, k)), down, lerp(45, end.fov, s), lerp(0, 9, s));
    return between(cam, end, smooth(Math.log(60), Math.log(1.5), la));
  }

  /** On the water, an arm's length or two from the buoy. */
  private beside(t: number, dt: number): Cam {
    const { truth } = this.p.answer;
    const look = (216 + (this.calm ? 0 : 0.55 * Math.min(t, 40))) * RAD;
    const r = 1.95 / 1000;
    const x = truth[0] - Math.sin(look) * r;
    const y = truth[1] - Math.cos(look) * r;
    return { x, y, alt: this.water(x, y, dt, 3, look) + 0.52, heading: look - 13 * RAD, pitch: -3.5 * RAD, roll: 0, fov: 44 };
  }

  // ------------------------------------------------------------ what is drawn on the water
  /** Thins the clouds over the stretch of sea that the story is about. */
  private openSky(): void {
    const { world: w, answer } = this.p;
    const b = this.beat;
    if (b) w.sat.gap([0, 0], answer.predicted, answer.legKm * 0.16, answer.legKm * 0.62, 0.10);
    else w.sat.gap(this.pan, this.pan, 9, 27, 0.15);
  }

  /** The missing boat's lamp, from filling the picture to a point of light far below. */
  private lampFlare(): void {
    const { world: w, boat } = this.p;
    this.flare.w = 0;
    const put = (p: THREE.Vector3, r: number, gain: number): void => { this.flare.set(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5, r, gain); };
    if (this.phase === 'lost') {
      const k = ease(ramp(LOST.push, LOST.end, this.t));
      if (k <= 0) return;
      boat.place(w.place(boat.x, boat.y));
      put((boat.u.uLampAt.value as THREE.Vector3).clone().project(w.camera), 0.014 * (190 ** k), 3.4 * smooth(0, 0.35, k));
    } else if (this.phase === 'above' && this.t < 1.2) {
      const k = this.beat!.open;
      put(w.place(0, 0).project(w.camera), 2.66 * (0.005 ** k), 3.4 * (1 - smooth(0.8, 1, k)));
    }
  }

  /** Brightness and visibility of everything drawn on the water. */
  private marks(): void {
    const p = this.p;
    const w = p.world;
    const { alt } = this.cam;
    const b = this.beat;
    const t = this.phase === 'above' ? this.t : 1e3;
    const sky = this.phase !== 'end' && this.phase !== 'lost' && this.phase !== 'opening' && this.phase !== 'dead';
    // Everything steps back for the one light that matters.
    const dim = b && this.phase === 'above' ? lerp(1, 0.36, b.dim) : 1;
    w.exposure *= dim;
    const g = 1 / w.exposure;
    const high = sky ? smooth(1_500, 9_000, alt) : 0;
    const px = w.renderHeight / 1080;
    for (const m of [p.judge, p.planned, p.app, p.half, p.lead, p.few, p.boatLight, p.lastSeen, p.lamp, p.appLight, p.buoy]) m.u.uLift.value = 0.4 + alt * 0.0016;

    // The visitor's own search. Once the answer begins it steps back and goes.
    const yours = b ? 0.30 * (1 - smooth(p.reveal.at.ask, p.reveal.at.app + 1, t)) : 1;
    p.judge.mesh.visible = this.path.length > 1 && high > 0 && yours > 0;
    p.judge.u.uTo.value = this.run;
    p.judge.u.uAlpha.value = p.planned.u.uAlpha.value = high * Math.min(1, yours * 2);
    p.judge.u.uGain.value = g * 1.3 * yours * dim;
    p.judge.u.uWidth.value = (b ? 1.6 : 2.6) * px;
    p.planned.mesh.visible = this.phase === 'plan' && this.path.length > 1;
    p.planned.u.uFrom.value = this.run;
    p.planned.u.uTo.value = this.plannedKm;
    p.planned.u.uGain.value = g * 0.8;
    p.planned.u.uWidth.value = 1.9 * px;

    // The runs, as one glow in the water.
    const step = b ? (b.hour / p.answer.hours) * 24 : 0;
    const glowAt = w.seaU.uGlowAt.value as THREE.Vector4;
    glowAt.w = 0;
    if (b && b.glow > 0 && high > 0) {
      p.glow.update(w.renderer, Math.max(step, 0.4));
      const { x, y, half } = p.glow.at;
      const [sx, sy] = p.glow.spread(step).std;
      const thin = (8 / Math.max(8, Math.sqrt(sx * sy))) ** 0.35;
      glowAt.set((x - this.cam.x) * 1000, -(y - this.cam.y) * 1000, 1 / (2000 * half), g * 0.62 * b.glow * thin * dim * high * lerp(1, 0.5, smooth(p.reveal.at.app - 0.4, p.reveal.at.app + 1.4, t)));
    }
    p.few.group.visible = !!b && b.glow > 0 && this.phase === 'above' && t < p.reveal.at.grown + 1.6;
    if (p.few.group.visible) {
      p.few.u.uStep.value = step;
      p.few.u.uJoin.value = 1;
      p.few.u.uWidth.value = 1.1 * px;
      p.few.u.uSize.value = 1;
      p.few.u.uGain.value = g * 0.7 * (1 - smooth(p.reveal.at.grown - 0.8, p.reveal.at.grown + 1.2, t));
      p.few.u.uTrace.value = 0.30;
    }
    p.half.mesh.visible = !!b && b.line > 0 && high > 0;
    if (b) {
      p.half.u.uTo.value = p.half.length * b.line;
      p.half.u.uGain.value = g * 0.85 * dim;
      p.half.u.uAlpha.value = 0.62 * high * (b.app === 'waiting' ? 1 : 0.6);
      p.half.u.uWidth.value = 1.7 * px;
    }

    // The missing boat's light, and the way it came.
    p.lamp.mesh.visible = p.lead.mesh.visible = !!b && this.phase === 'above' && b.light > 0;
    if (b && p.lamp.mesh.visible) {
      (p.lamp.u.uAt.value as THREE.Vector2).set(...this.leadAt(b.hour));
      p.lamp.u.uSize.value = 190 * px;
      p.lamp.u.uGain.value = g * 3.4 * b.light * smooth(0.6, 1, b.open);
      p.lead.u.uTo.value = p.lead.length * (b.hour / p.answer.hours);
      p.lead.u.uGain.value = g * 0.8;
      p.lead.u.uAlpha.value = 0.5 * b.light;
      p.lead.u.uWidth.value = 1.7 * px;
    }

    // The app's boat and its strip.
    p.app.mesh.visible = !!b && b.appKm > 0 && high > 0;
    p.appLight.mesh.visible = !!b && b.app !== 'waiting' && this.phase === 'above';
    if (b) {
      p.app.u.uTo.value = b.appKm;
      p.app.u.uGain.value = g * 1.5 * dim;
      p.app.u.uAlpha.value = high;
      p.app.u.uWidth.value = 2.6 * px;
      const a = p.app.at(b.appKm);
      (p.appLight.u.uAt.value as THREE.Vector2).set(a.x, a.y);
      p.appLight.u.uSize.value = 76 * px;
      p.appLight.u.uGain.value = g * 2.6 * dim;
    }

    // The app's diesel, going down with its km.
    const { at } = p.reveal;
    const show = b && this.phase === 'above' && !this.calm ? smooth(at.app - 0.5, at.app + 0.2, t) * (1 - smooth(at.marker - 0.4, at.marker - 0.05, t)) : 0;
    w.inset = null;
    if (b && show > 0) {
      p.boat.can.set(1 - b.appKm / TANK_KM, show, 1.5);
      w.inset = { scene: p.boat.can.scene, camera: p.boat.can.camera, ...canPlace(aspect(w)) };
    }

    const chart = w.seaU.uChartAt.value as THREE.Vector4;
    chart.set((p.strips.centre[0] - this.cam.x) * 1000, -(p.strips.centre[1] - this.cam.y) * 1000, 1 / (220 * 1000), high * g * dim);
    (w.seaU.uStripA.value as THREE.Vector3).set(0.055, 0.085, 0.10).multiplyScalar(yours);
    (w.seaU.uStripB.value as THREE.Vector3).set(0.10, 0.20, 0.21);

    p.boatLight.mesh.visible = !b && high > 0;
    (p.boatLight.u.uAt.value as THREE.Vector2).set(p.boat.x, p.boat.y);
    p.boatLight.u.uSize.value = 70 * px;
    p.boatLight.u.uGain.value = g * high * 2.6;
    p.lastSeen.mesh.visible = high > 0 && (!b || (this.phase === 'above' && b.app === 'waiting'));
    p.lastSeen.u.uSize.value = 56 * px;
    p.lastSeen.u.uGain.value = g * high * (b ? 0.8 * smooth(0.9, 1.6, t) : 1.2);
    p.lastSeen.u.uRing.value = b ? 0 : (this.time * 0.42) % 1;
    p.buoy.mesh.visible = !!b && b.marker > 0 && alt > 40 && this.phase !== 'end';
    if (p.buoy.mesh.visible) {
      const q = this.phase === 'dive' ? 3 : t - at.marker;
      p.buoy.u.uSize.value = 260 * px;
      p.buoy.u.uGain.value = g * 5.0 * b!.marker * (1 + 1.6 * Math.exp(-Math.max(q, 0) * 1.8)) * smooth(40, 900, alt);
      p.buoy.u.uRing.value = q < 0 || this.phase === 'dive' ? 0 : (q * 0.45) % 1;
    }
    // One warm light in the film, and it is the missing boat's.
    p.boat.u.uLamp.value = this.phase === 'lost' ? (g / dim) * lerp(0.55, 0.85, smooth(4, -3, w.sunAlt)) * (1 - 0.6 * smooth(12, 40, w.sunAlt)) : 0;
  }

  /** A stretch of sea as long as a round number of km, square to the view. Only while the app searches. */
  scaleBar(): { from: Pt; to: Pt; km: number } | null {
    const b = this.beat;
    const { world: w } = this.p;
    if (!b || this.phase !== 'above' || b.app !== 'running') return null;
    const el = w.renderer.domElement;
    const end = w.pick(1 - 2 * Math.max(0.045, 22 / el.clientWidth), -0.62);
    if (!end) return null;
    const km = 10;
    const h = this.cam.heading;
    return { from: [end[0] - km * Math.cos(h), end[1] + km * Math.sin(h)], to: end, km };
  }

  /** Where the predicted path is after `h` hours, km. */
  leadAt(h: number): Pt {
    const d = this.p.answer.drift;
    const k = clamp(h / this.p.answer.hours) * (d.length - 1);
    const i = Math.min(d.length - 2, Math.floor(k));
    return [lerp(d[i][0], d[i + 1][0], k - i), lerp(d[i][1], d[i + 1][1], k - i)];
  }
}
