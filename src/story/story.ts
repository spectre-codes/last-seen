// The whole sequence as one unbroken camera: in the boat, up over the water, the search, back down as
// the diesel runs out, two seconds of nothing, and the climb that shows where the sea really took them.
import * as THREE from 'three';
import type { Boat } from '../render/boat.ts';
import type { Beacon, FewRuns, Particles, Strips, Track } from '../render/marks.ts';
import type { View, World } from '../render/world.ts';
import { TANK_KM, smoothDrawn, truncatePolyline, type Pt, type RoutePt } from '../model/track.ts';
import { judge, lastSeenSquare, type Answer, type Verdict } from './answer.ts';
import { clamp, curve, ease, lerp, lerpAngle, ramp, smooth } from './curves.ts';
import type { Evening } from './light.ts';
import { STILL, type Beat, type Reveal } from './reveal.ts';

const RAD = Math.PI / 180;
export type Phase = 'opening' | 'rise' | 'plan' | 'run' | 'dead' | 'climb' | 'end';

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
  world: World; boat: Boat; evening: Evening; answer: Answer;
  judge: Track; planned: Track; app: Track; real: Track;
  /** The predicted path, the line round half of the runs, and the thirty runs drawn one by one. */
  lead: Track; half: Track; few: FewRuns; reveal: Reveal;
  strips: Strips; particles: Particles; boatLight: Beacon; lastSeen: Beacon; buoy: Beacon; leadLight: Beacon; appLight: Beacon;
}

/** What the page (text, sound) needs to know each frame. */
export interface Status {
  phase: Phase; t: number; fuelKm: number; plannedKm: number; beat: Beat | null; alt: number; engine: number; boatPitch: number;
  buoyLit: boolean; mine: Verdict | null; skipped: boolean;
  /** Seconds since the last frame. */
  dt: number;
}

const WEST = 284 * RAD;
/** Height of the Sun, degrees, when the diesel ends: just gone, with the sky still lighting the water. */
const DUSK = -3.3;
/** Roughly where the Moon and Venus are at dusk that evening. */
const MOONWARD = 266 * RAD;
/** The way from the boat to the answer keeps this heading throughout, so nobody has to find their bearings again. */
const LOOK = 268 * RAD;
const PLAN: Cam = { x: 0, y: 0, alt: 50_000, heading: WEST, pitch: -59 * RAD, roll: 0, fov: 45 };

/** Height over the finished drift, in metres per km of it. */
const WIDE = 1180;

/** Heights against seconds. Slow while the boat can still be seen as a boat, then a steady gain, then a soft stop. */
const lift = (keys: readonly (readonly [number, number])[]): ((t: number) => number) => curve(keys.map(([t, m]) => [t, Math.log(m)]));
const RISE_S = 11.6;
const riseAlt = lift([[0, 2.2], [1.8, 3.6], [4.4, 17], [6.6, 130], [8.4, 1_800], [9.9, 17_000], [RISE_S, PLAN.alt]]);

/** Where the diesel can stands on the page while the app searches: shares of the page, from the bottom left. */
export function canPlace(aspect: number): { x: number; y: number; w: number; h: number } {
  const h = aspect < 1 ? 0.10 : 0.215;
  return { x: 0.036, y: aspect < 1 ? 0.225 : 0.235, w: (h * 0.86) / aspect, h };
}

const aspect = (w: World): number => w.camera.aspect;

export class Story {
  phase: Phase = 'opening';
  t = 0;
  time = 60;
  calm = false;
  skipped = false;
  drawing = false;
  mine: Verdict | null = null;
  /** The route as it was given, and as it is sailed, drawn and judged: hand-drawn corners are rounded. */
  private given: RoutePt[] = [[0, 0]];
  private path: Pt[] = [[0, 0]];
  private plannedKm = 0;
  private run = 0;
  private speed = 0;
  private dt = 0;
  private from: Cam = PLAN;
  private eye: Cam = PLAN;
  /** How long the opening lasted: its slow look down and its sinking Sun carry on from there. */
  private openS = 0;
  private wake = 0.12;
  private headPitch = 0;
  private headRoll = 0;
  private engine = 1;
  private cam: Cam = PLAN;
  private endHeading = WEST;
  private fadeTo: (() => void) | null = null;
  private fadeT = 0;
  private readonly climbAlt: (t: number) => number;
  /** What the search view is centred on, km. It follows the route when it nears the edge of the screen. */
  private pan: Pt = [0, 0];

  constructor(private readonly p: Parts) {
    p.app.set(p.answer.plan);
    p.real.set(p.answer.fixes);
    p.lead.set(p.answer.drift);
    this.climbAlt = lift([[0, 2.2], [2.2, 3.8], [5.0, 18], [7.4, 140], [9.4, 1_900], [11.2, 17_000], [12.6, 52_000], [STILL, this.reach * WIDE]]);
    p.boat.heading = WEST;
    const at = p.buoy.u.uAt.value as THREE.Vector2;
    at.set(...p.answer.truth);
  }

  // ------------------------------------------------------------ what the visitor can do
  search(): void {
    if (this.phase !== 'opening') return;
    if (this.calm) this.cut(() => this.go('plan'));
    else this.go('rise');
  }

  /** Adds a point to the route. Everything after the last drop of diesel is cut off. */
  steer(x: number, y: number, minStep = 0.35, soft = true): void {
    if (this.phase !== 'plan' && this.phase !== 'rise') return;
    const last = this.given.at(-1)!;
    if (this.plannedKm >= TANK_KM - 1e-6 || Math.hypot(x - last[0], y - last[1]) < minStep) return;
    this.setPath([...this.given, [x, y, soft]]);
  }

  /** Keyboard steering: one 2 km leg, up being away from you. */
  nudge(right: number, away: number): void {
    const last = this.given.at(-1)!;
    const [f, r] = [Math.sin(WEST), Math.cos(WEST)];
    this.steer(last[0] + 2 * (away * f + right * r), last[1] + 2 * (away * r - right * f), 0.1, false);
  }

  get boatAt(): { x: number; y: number } { return this.p.boat; }

  /** Strategy (a): spend the tank on a square around the last seen point. */
  searchLastSeen(): void {
    if ((this.phase !== 'plan' && this.phase !== 'rise') || this.run > 0.5) return;
    this.setPath(lastSeenSquare());
  }

  skip(): void {
    if (this.phase === 'end') return;
    if (this.phase === 'climb') return this.cut(() => this.go('end'));
    this.cut(() => {
      this.skipped = this.path.length < 2;
      if (this.path.length > 1) {
        this.setPath(this.plannedKm > 1 ? this.given : lastSeenSquare());
        this.run = this.plannedKm;
        this.mine = judge(this.path, this.p.answer.truth);
      }
      this.run = Math.max(this.run, 0);
      this.engine = 0;
      this.settleBoat();
      this.go('climb');
      this.t = this.calm ? STILL : 6.2;
    });
  }

  again(): void {
    this.cut(() => {
      this.path = [[0, 0]];
      this.plannedKm = this.run = this.speed = 0;
      this.engine = 1;
      this.mine = null;
      this.skipped = false;
      this.p.boat.heading = WEST;
      this.pan = [0, 0];
      this.setPath([[0, 0]]);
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
  }

  private setPath(pts: RoutePt[]): void {
    this.given = pts;
    this.path = pts.length > 1 ? truncatePolyline(smoothDrawn(pts), TANK_KM) : [[0, 0]];
    this.p.judge.set(this.path);
    this.p.planned.set(this.path);
    this.plannedKm = this.p.judge.length;
  }

  private settleBoat(): void {
    if (this.path.length > 1) {
      const at = this.p.judge.at(this.run);
      this.p.boat.x = at.x;
      this.p.boat.y = at.y;
    }
    this.p.boat.heading = this.endHeading;
  }

  status(): Status {
    return {
      phase: this.phase, t: this.t, fuelKm: TANK_KM - this.run, plannedKm: this.plannedKm, beat: this.beat, alt: this.cam.alt,
      engine: this.engine, boatPitch: this.p.boat.pose.pitch, buoyLit: (this.beat?.marker ?? 0) > 0,
      mine: this.mine, skipped: this.skipped, dt: this.dt,
    };
  }

  /** What the answer is showing right now, or null before it starts. */
  get beat(): Beat | null {
    return this.phase === 'climb' ? this.p.reveal.beat(this.t) : this.phase === 'end' ? this.p.reveal.beat(1e3) : null;
  }

  /** Km from the last seen point that the answer has to show: the drift and the search at the end of it. */
  private get reach(): number { return Math.max(this.p.answer.legKm, this.p.answer.driftKm); }

  /** The path of the sun through the story: the tank burns, and so does the day. */
  private get sunAlt(): number {
    if (this.phase === 'climb' || this.phase === 'end') {
      return lerp(DUSK, DUSK - 0.3, smooth(1, 30, this.phase === 'end' ? 30 : this.t));
    }
    const burnt = this.run / TANK_KM;
    const day = lerp(7.6 - 1.2 * ramp(0, 30, this.openS), 6.4, this.phase === 'opening' ? 0 : this.phase === 'rise' ? smooth(0, RISE_S, this.t) : 1);
    return lerp(day, DUSK, burnt ** 1.12);
  }

  /** Moves the story on by dt seconds. With draw off nothing is rendered, for scripted fast-forwards. */
  step(dt: number, draw = true): void {
    dt = this.dt = Math.min(dt, 0.1);
    this.time += dt;
    if (this.phase === 'opening') this.openS = this.t + dt;
    this.t += dt;
    const { world: w, boat, evening } = this.p;

    if (this.fadeTo) {
      this.fadeT += dt / 0.45;
      if (this.fadeT >= 1) {
        const f = this.fadeTo;
        this.fadeTo = null;
        f();
      }
    } else this.fadeT = Math.max(0, this.fadeT - dt / 0.7);

    this.sail(dt);
    if (this.phase === 'plan') {
      const head = this.path.at(-1)!;
      const d = Math.hypot(head[0] - this.pan[0], head[1] - this.pan[1]);
      const k = d > 15 ? (1 - 15 / d) * clamp(dt * 0.9) : 0;
      this.pan = [lerp(this.pan[0], head[0], k), lerp(this.pan[1], head[1], k)];
    }
    boat.fuel = 1 - this.run / TANK_KM;
    boat.float(w.ocean, this.time);
    this.eye = this.eyeCam(dt);
    this.cam = this.camera();
    if (this.phase === 'rise' && this.t >= RISE_S) this.go('plan');
    if (this.phase === 'dead' && this.t >= 4.0) this.calm ? this.cut(() => { this.go('climb'); this.t = STILL; }) : this.go('climb');
    if (this.phase === 'climb' && this.t >= this.p.reveal.at.end) this.go('end');

    if (!draw) return;
    evening.set(this.sunAlt, this.cam);
    w.fade = (1 - ease(this.fadeT)) * (this.phase === 'opening' ? ease(this.t / 2.2) : 1);
    this.openSky();
    this.marks();
    const v: View = this.cam;
    w.look(v);
    this.p.strips.update(w.renderer);
    this.p.particles.update(w.renderer, w.camera, w.res.value.x, w.res.value.y);
    w.render(v, this.time);
  }

  /** Moves the boat along the drawn route, slowing to real speed as the last diesel goes. */
  private sail(dt: number): void {
    const active = this.phase === 'plan' || this.phase === 'run';
    const left = this.plannedKm - this.run;
    if (active && left > 0) {
      const full = this.plannedKm >= TANK_KM - 1e-3;
      const cruise = this.phase === 'run' ? 11 : 9;
      const want = Math.min(cruise, left * (full ? 0.8 : 3) + 0.0006);
      this.speed += (want - this.speed) * clamp(dt * 5);
      this.run = Math.min(this.plannedKm, this.run + Math.min(this.speed, want * 1.05) * dt);
      const at = this.p.judge.at(this.run);
      this.p.boat.x = at.x;
      this.p.boat.y = at.y;
      // On the last stretch the bow swings round to the light.
      this.p.boat.heading = full ? lerpAngle(at.heading, this.endHeading, smooth(2.5, 0.12, left)) : at.heading;
      if (full && this.phase === 'plan') this.go('run');
      if (full && left < 0.0004) {
        this.run = this.plannedKm;
        this.mine = judge(this.path, this.p.answer.truth);
        this.go('dead');
      }
    }
    // The engine coughs on the last drops, catches once, and stops.
    if (this.phase === 'dead') this.engine = this.t < 0.95 ? (Math.sin(this.t * 21) > 0.1 ? 0.75 : 0.1) : 0;
    const wake = this.phase === 'opening' ? 0.12 : this.phase === 'run' ? lerp(0.25, 0.95, clamp(left * 4)) : this.phase === 'dead' ? 0.25 * Math.exp(-this.t) : this.phase === 'climb' ? 0.02 : 0.4;
    this.wake += (wake - this.wake) * clamp(dt * 2);
    this.p.world.seaU.uWake.value = this.wake;
  }

  private eyeCam(dt: number): Cam {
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
    let look = -9.5;
    if (this.phase === 'opening' || this.phase === 'rise') look = lerp(-7, -12.5, smooth(8.5, 13.5, this.openS));
    let turn = 0;
    let up = 0;
    // First at the empty can, then up, to where the Moon and Venus are.
    if (this.phase === 'run') look = -13;
    if (this.phase === 'dead' || this.phase === 'climb') {
      up = this.phase === 'climb' ? 1 : smooth(1.0, 3.6, this.t);
      look = lerp(-13, 12, up);
      turn = -14 * RAD * up;
    }
    return {
      x: boat.x + e.x / 1000, y: boat.y - e.z / 1000, alt: Math.max(0.6, e.y),
      heading: boat.heading + turn + (drift - 0.012) * calm, pitch: look * RAD + (this.headPitch + 0.004 * Math.sin(t * 0.7)) * calm, roll: this.headRoll * calm, fov: lerp(54, 46, up),
    };
  }

  private camera(): Cam {
    // Looking down on the search: the last seen point sits a little below the middle.
    const back = (PLAN.alt / 1000) / Math.tan(57 * RAD);
    const plan: Cam = { ...PLAN, x: this.pan[0] - Math.sin(WEST) * back, y: this.pan[1] - Math.cos(WEST) * back };
    switch (this.phase) {
      case 'opening': return this.eye;
      case 'rise': {
        // Straight up and back, with the boat in the middle of the picture all the way.
        const la = riseAlt(this.t);
        const alt = Math.exp(la);
        const d = this.above(la);
        const cam = this.over([lerp(this.p.boat.x, this.pan[0], d), lerp(this.p.boat.y, this.pan[1], d)], alt, WEST, lerp(19, 57, d), lerp(8, -2, d), lerp(52, 45, d));
        return between(this.eye, cam, smooth(0.2, 3.4, this.t));
      }
      case 'plan': return this.t < 1 && this.from.alt > 1000 ? between(this.from, plan, ease(this.t)) : plan;
      case 'run': {
        const left = this.plannedKm - this.run;
        if (this.calm) return left < 0.02 ? this.eye : plan;
        // Come down in step with the diesel: the height is always about the distance still to go.
        const alt = clamp(left * 1900, 2.2, PLAN.alt);
        const t = clamp(Math.log(PLAN.alt / alt) / Math.log(PLAN.alt / 2.2));
        const low = smooth(260, 6, alt);
        // The horizon comes into view early, so the way down is flown towards the light and not into black water.
        const pitch = lerp(PLAN.pitch, -11 * RAD, smooth(0.0, 0.62, t));
        const dist = (alt / 1000) / Math.tan(lerp(57, 17, smooth(0, 0.62, t)) * RAD);
        const b = this.p.boat;
        // Swing over to the boat before the way down gets steep, so it never leaves the picture.
        const follow = smooth(48, 13, left);
        const chase: Cam = {
          x: lerp(this.pan[0], b.x, follow) - Math.sin(WEST) * dist, y: lerp(this.pan[1], b.y, follow) - Math.cos(WEST) * dist,
          alt, heading: WEST, pitch, roll: 0, fov: lerp(45, 54, t),
        };
        return low > 0 ? between(chase, this.eye, low) : chase;
      }
      case 'dead': return this.eye;
      case 'climb': return this.climb(this.t);
      case 'end': return this.climb(this.p.reveal.at.end + Math.min(this.t, 60) * 0.12);
    }
  }

  /** 0 near the water, 1 high up: how far a view has turned from "beside the boat" to "a map of the sea". */
  private above(logAlt: number): number { return smooth(Math.log(12), Math.log(16_000), logAlt); }

  /** A camera that sees `at` (km) from `alt` metres, `down` degrees below level; `raise` degrees tips the view up from it. */
  private over(at: Pt, alt: number, heading: number, down: number, raise: number, fov: number, side = 0): Cam {
    const d = alt / 1000 / Math.tan(down * RAD);
    return {
      x: at[0] - Math.sin(heading) * d - Math.cos(heading) * side * d, y: at[1] - Math.cos(heading) * d + Math.sin(heading) * side * d,
      alt, heading, pitch: (raise - down) * RAD, roll: 0, fov,
    };
  }

  private climb(t: number): Cam {
    const { boat, answer, reveal } = this.p;
    const { at } = reveal;
    const R = this.reach;
    // A phone held upright sees less to the sides, so everything is framed from further out.
    const tall = 1 + 0.6 * clamp((1 - aspect(this.p.world)) * 2);
    // Three views: the whole drift; closer, over the app's search; and back a little for the result.
    const search = smooth(at.app - 0.4, at.square + 0.6, t);
    const result = smooth(at.real - 0.2, at.result + 0.8, t);
    const creep = 1 - 0.0022 * Math.max(0, t - STILL);
    const high = Math.log(R * WIDE * creep);
    const la = Math.log(tall) * smooth(9, STILL, t) + (t < STILL ? this.climbAlt(t) : lerp(lerp(high, Math.log(R * 470), search), Math.log(R * 640), result));
    const alt = Math.exp(la);
    const share = lerp(lerp(0.62, 0.86, search), 0.80, result);
    // The words stand on the left, so the sea's story sits a little to the right.
    const side = clamp(aspect(this.p.world) - 1, 0, 0.8) * smooth(9, STILL, t) * lerp(lerp(0.03, 0.02, search), 0.12, result);
    const d = this.above(la);
    const s = smooth(Math.log(1_800), Math.log(R * 900), Math.min(la, Math.log(R * 900)));
    const target: Pt = [lerp(boat.x, answer.predicted[0] * share, s), lerp(boat.y, answer.predicted[1] * share, s)];
    const down = lerp(lerp(19, 35, d), 36, search);
    const cam = this.over(target, alt, LOOK, down, lerp(8, lerp(lerp(2.5, 5, search), -3.5, result), d), lerp(50, 46, d), side);
    const leave = smooth(0.2, 3.8, t);
    if (leave >= 1) return cam;
    // Leaving the boat, pass the lamp post on its open side instead of right behind it.
    const c = between(this.eye, cam, leave);
    const aside = 0.0010 * smooth(0, 0.12, leave) * (1 - smooth(0.35, 1, leave));
    return { ...c, x: c.x - Math.cos(boat.heading) * aside, y: c.y + Math.sin(boat.heading) * aside };
  }

  /** Parts the clouds: over the search when seen from above, and round the camera as it passes through them. */
  private openSky(): void {
    const { alt } = this.cam;
    const gap = this.p.world.gap;
    const above = smooth(Math.log(2_500), Math.log(16_000), Math.log(alt));
    const after = this.phase === 'climb' || this.phase === 'end';
    // In the opening the sky is left whole. At the end of the run it is clear where the Moon and Venus stand.
    const early = this.phase === 'opening' || this.phase === 'rise';
    const on = early ? smooth(Math.log(20), Math.log(450), Math.log(alt)) : 1;
    const ahead = early ? 0 : 2.6 * (1 - above);
    const [x, y] = after ? this.p.answer.predicted.map((v) => v * 0.62) : this.pan;
    // From above, the thin ice cloud would lie over the whole picture like a red veil.
    this.p.world.clouds.uniforms.uCloudAmount.value.y = lerp(0.9, 0.24, above);
    gap.x = lerp(this.cam.x + ahead * Math.sin(MOONWARD), x, above);
    gap.y = lerp(this.cam.y + ahead * Math.cos(MOONWARD), y, above);
    gap.inner = on * lerp(3, after ? this.reach * 0.35 : 12, above);
    gap.outer = on * lerp(8, after ? this.reach * 1.05 : 44, above);
  }

  /** Brightness and visibility of everything drawn on the water. */
  private marks(): void {
    const p = this.p;
    const w = p.world;
    const { alt } = this.cam;
    const g = 1 / w.exposure;
    const b = this.beat;
    const t = this.phase === 'end' ? p.reveal.at.end : this.t;
    const at_ = p.reveal.at;
    const high = smooth(400, 3500, alt);
    const px = w.renderHeight / 1080;
    for (const m of [p.judge, p.planned, p.app, p.real, p.lead, p.half, p.few, p.boatLight, p.lastSeen, p.buoy, p.leadLight, p.appLight, p.particles]) m.u.uLift.value = 0.4 + alt * 0.0016;

    // The visitor's own search. Once the answer begins it steps back, but never goes away.
    p.judge.mesh.visible = this.path.length > 1 && high > 0;
    p.judge.u.uTo.value = this.run;
    p.judge.u.uAlpha.value = p.planned.u.uAlpha.value = high;
    p.judge.u.uGain.value = g * lerp(1.5, 0.42, b ? smooth(9, STILL, t) : 0);
    p.judge.u.uWidth.value = lerp(2.4, 1.6, b ? smooth(9, STILL, t) : 0) * px;
    p.planned.mesh.visible = !b && this.path.length > 1 && high > 0;
    p.planned.u.uFrom.value = this.run;
    p.planned.u.uTo.value = this.plannedKm;
    p.planned.u.uGain.value = g;
    p.planned.u.uWidth.value = 1.9 * px;

    // The runs.
    const step = (h: number): number => (h / p.answer.hours) * 24;
    p.particles.mesh.visible = !!b && b.show > 0 && b.all > 0;
    if (b && p.particles.mesh.visible) {
      const u = p.particles.u;
      u.uStep.value = step(b.all);
      u.uShow.value = b.show;
      u.uTail.value = 2.4;
      u.uSize.value = Math.max(2, 3.2 * px);
      // One run counts for less while they are crowded, so the shape stays readable from the first hour on.
      const kmPx = (2 * Math.tan((this.cam.fov * RAD) / 2) * (alt / 1000) * 1.75) / w.renderHeight;
      const spread = Math.max(1, (b.all / p.answer.hours) * this.reach * 0.36);
      const perPx = ((100_000 / (2 * Math.PI * spread * spread)) * kmPx * kmPx) / Math.sin(35 * RAD);
      u.uDot.value = Math.min(0.6, 0.55 / perPx);
      // On a narrow page the same runs share far fewer pixels. Dimming them there keeps the mist from filling up to one flat tone.
      u.uDot.value *= Math.min(1, aspect(w) ** 0.9);
      u.uTrail.value = u.uDot.value * 0.20;
      p.particles.look.uGain.value = g * 0.62;
      p.particles.look.uDim.value = b.dim;
    }
    p.few.group.visible = !!b && b.join > 0;
    if (b && p.few.group.visible) {
      const crowd = 1 - 0.80 * b.show * clamp(b.all / 8) - 0.12 * (1 - b.dim);
      p.few.u.uStep.value = step(b.few);
      p.few.u.uJoin.value = b.join;
      p.few.u.uWidth.value = 1.3 * px;
      p.few.u.uSize.value = 13 * px;
      p.few.u.uGain.value = g * 1.1 * Math.max(0.06, crowd);
      p.few.u.uTrace.value = 0.42;
    }
    p.lead.mesh.visible = !!b && b.one > 0;
    p.leadLight.mesh.visible = p.lead.mesh.visible && b!.app === 'waiting';
    if (b && p.lead.mesh.visible) {
      const k = b.one / p.answer.hours;
      const quiet = lerp(1, 0.35, Math.max(1 - (b.dim - 0.33) / 0.67, 0));
      p.lead.u.uTo.value = p.lead.length * k;
      p.lead.u.uGain.value = g * 1.5 * quiet;
      p.lead.u.uAlpha.value = 0.75 * quiet;
      p.lead.u.uWidth.value = 1.8 * px;
      const [x, y] = this.leadAt(b.one);
      (p.leadLight.u.uAt.value as THREE.Vector2).set(x, y);
      p.leadLight.u.uSize.value = 64 * px;
      p.leadLight.u.uGain.value = g * 2.2 * quiet;
    }
    p.half.mesh.visible = !!b && b.line > 0;
    if (b) {
      p.half.u.uTo.value = p.half.length * b.line;
      p.half.u.uGain.value = g * 1.25;
      p.half.u.uAlpha.value = lerp(0.85, 0.5, 1 - (b.dim - 0.33) / 0.67);
      p.half.u.uWidth.value = 2.2 * px;
      p.half.u.uSoft.value = 1;
    }

    // The app's boat, its strip, and what it finds.
    p.app.mesh.visible = !!b && b.appKm > 0;
    p.appLight.mesh.visible = !!b && b.app !== 'waiting';
    if (b) {
      p.app.u.uTo.value = b.appKm;
      p.app.u.uGain.value = g * 1.6;
      p.app.u.uWidth.value = 2.2 * px;
      const a = p.app.at(b.appKm);
      (p.appLight.u.uAt.value as THREE.Vector2).set(a.x, a.y);
      p.appLight.u.uSize.value = 60 * px;
      p.appLight.u.uGain.value = g * 2.6;
      p.real.u.uTo.value = p.real.length * b.real;
      p.real.u.uGain.value = g * 2.4;
      p.real.u.uWidth.value = 2.4 * px;
    }
    p.real.mesh.visible = !!b && b.real > 0;

    // The app's diesel, going down with its km. The can stands in the corner, above the words.
    const show = b && !this.calm ? smooth(at_.app - 1.2, at_.app - 0.2, t) * (1 - smooth(at_.result - 1, at_.result, t)) : 0;
    w.inset = null;
    if (b && show > 0) {
      const k = canPlace(aspect(w));
      p.boat.can.set(1 - b.appKm / TANK_KM, show, 2.1 * p.evening.onWater / w.exposure);
      w.inset = { scene: p.boat.can.scene, camera: p.boat.can.camera, ...k };
    }

    const at = w.seaU.uChartAt.value as THREE.Vector4;
    at.set((p.strips.centre[0] - this.cam.x) * 1000, -(p.strips.centre[1] - this.cam.y) * 1000, 1 / (220 * 1000), smooth(900, 9000, alt) * g);
    (w.seaU.uStripA.value as THREE.Vector3).set(0.045, 0.072, 0.085).multiplyScalar(b ? lerp(1, 0.45, smooth(9, STILL, t)) : 1);
    (w.seaU.uStripB.value as THREE.Vector3).set(0.13, 0.27, 0.27);

    const far = smooth(250, 2500, alt);
    p.boatLight.mesh.visible = far > 0;
    (p.boatLight.u.uAt.value as THREE.Vector2).set(p.boat.x, p.boat.y);
    p.boatLight.u.uSize.value = 40 * px;
    p.boatLight.u.uGain.value = g * far * (b ? lerp(1.8, 0.45, smooth(10, at_.one, t)) : 2.2);
    p.lastSeen.mesh.visible = far > 0;
    p.lastSeen.u.uSize.value = 56 * px;
    p.lastSeen.u.uGain.value = g * far * 1.6;
    p.lastSeen.u.uRing.value = b ? 0 : (this.time * 0.42) % 1;
    p.buoy.mesh.visible = !!b && b.marker > 0;
    const q = t - at_.marker + (this.phase === 'end' ? this.t : 0);
    p.buoy.u.uSize.value = 150 * px;
    p.buoy.u.uGain.value = g * 4.2 * (b?.marker ?? 0) * (1 + 1.6 * Math.exp(-Math.max(q, 0) * 1.8));
    p.buoy.u.uRing.value = q < 0 ? 0 : (q * 0.45) % 1;
    p.boat.u.uLamp.value = g * 0.75 * smooth(1.5, -2, w.sunAlt);
  }

  /**
   * A stretch of sea as long as a round number of km, lying square to the view beside the place that matters:
   * the predicted point in the answer, the middle of the search before it. Null when there is nothing to measure.
   */
  scaleBar(): { from: Pt; to: Pt; km: number } | null {
    const b = this.beat;
    const { world: w, answer } = this.p;
    if (this.cam.alt < (b ? 9_000 : 30_000) || (b && this.phase === 'climb' && this.t < STILL - 0.8) || this.phase === 'rise') return null;
    const mark = w.toScreen(...(b ? answer.predicted : this.pan));
    if (!mark) return null;
    const el = w.renderer.domElement;
    // On a narrow page the labels need that line, so the bar stands a little lower. It is measured where it stands.
    const y = mark.y + (aspect(w) < 1 ? 0.055 * el.clientHeight : 0);
    const end = w.pick(1 - 2 * Math.max(0.042, 20 / el.clientWidth), 1 - (2 * y) / el.clientHeight);
    if (!end) return null;
    // Whole tens where they fit; the drift decides, so the number never changes while the camera moves.
    const km = b ? [100, 50, 20, 10, 5].find((k) => k <= this.reach * 0.3) ?? 2 : 10;
    const h = this.cam.heading;
    return { from: [end[0] - km * Math.cos(h), end[1] + km * Math.sin(h)], to: end, km };
  }

  /** The point of a route that stands furthest to one side in the answer's view, where its label has room. */
  private edge(route: readonly Pt[], right: 1 | -1): Pt {
    const across = ([x, y]: Pt): number => right * (x * Math.cos(LOOK) - y * Math.sin(LOOK));
    return route.reduce((m, p) => (across(p) > across(m) ? p : m), route[0]);
  }
  get mineEdge(): Pt { return this.edge(this.path, -1); }
  /** The outermost corner the app's boat has reached so far. */
  get appCorner(): Pt {
    const { app, answer } = this.p;
    const done = this.beat?.appKm ?? 0;
    let s = 0;
    const past = answer.plan.filter((p, i) => { s += i ? Math.hypot(p[0] - answer.plan[i - 1][0], p[1] - answer.plan[i - 1][1]) : 0; return i > 0 && s <= done; });
    return past.length ? this.edge(past, 1) : [app.at(done).x, app.at(done).y];
  }
  /** Where the predicted path is after `h` hours, km. */
  leadAt(h: number): Pt {
    const d = this.p.answer.drift;
    const k = clamp(h / this.p.answer.hours) * (d.length - 1);
    const i = Math.min(d.length - 2, Math.floor(k));
    return [lerp(d[i][0], d[i + 1][0], k - i), lerp(d[i][1], d[i + 1][1], k - i)];
  }
}
