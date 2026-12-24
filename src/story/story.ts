// The whole sequence as one unbroken camera: in the boat, up over the water, the search, back down as
// the diesel runs out, two seconds of nothing, and the climb that shows where the sea really took them.
import * as THREE from 'three';
import type { Boat } from '../render/boat.ts';
import type { Beacon, Particles, Strips, Track } from '../render/marks.ts';
import type { View, World } from '../render/world.ts';
import { TANK_KM, truncatePolyline, type Pt } from '../model/track.ts';
import { judge, lastSeenSquare, type Answer, type Verdict } from './answer.ts';
import { clamp, curve, ease, lerp, lerpAngle, ramp, smooth } from './curves.ts';
import type { Evening } from './light.ts';

const RAD = Math.PI / 180;
export type Phase = 'opening' | 'rise' | 'plan' | 'run' | 'dead' | 'climb' | 'end';
export type Shot = 'final' | 'west' | 'overhead' | 'follow';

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
  judge: Track; planned: Track; app: Track; real: Track; straight: Track;
  strips: Strips; particles: Particles; boatLight: Beacon; lastSeen: Beacon; buoy: Beacon;
}

/** What the page (text, sound) needs to know each frame. */
export interface Status {
  phase: Phase; t: number; fuelKm: number; plannedKm: number; hour: number; alt: number; engine: number; boatPitch: number;
  buoyLit: boolean; mine: Verdict | null; skipped: boolean;
}

const WEST = 284 * RAD;
/** Roughly where the Moon and Venus are at dusk that evening. */
const MOONWARD = 266 * RAD;
const PLAN: Cam = { x: 0, y: 0, alt: 50_000, heading: WEST, pitch: -59 * RAD, roll: 0, fov: 45 };
export const CLIMB_S = 31;

/** Height, model hour and text cues over the climb, in seconds after it starts. */
const climbAlt = curve([[0, Math.log(2)], [1.6, Math.log(3.2)], [5.2, Math.log(120)], [9.2, Math.log(6_500)], [13, Math.log(36_000)], [17, Math.log(66_000)], [21.8, Math.log(94_000)], [23.5, Math.log(94_000)], [CLIMB_S, Math.log(52_000)]]);
const finalAlt = curve([[0, Math.log(2)], [1.6, Math.log(3.2)], [5.2, Math.log(130)], [9.2, Math.log(5_500)], [13, Math.log(17_000)], [16.5, Math.log(34_000)], [21.8, Math.log(80_000)], [23.4, Math.log(80_000)], [CLIMB_S, Math.log(54_000)]]);
const climbHour = curve([[8.6, 0], [10.5, 1.4], [21, 24]]);
export const CUE = { plan: 21.6, planEnd: 25.0, real: 25.6, buoy: 27.8, text: 28.6 } as const;

const aspect = (w: World): number => w.camera.aspect;

export class Story {
  phase: Phase = 'opening';
  t = 0;
  time = 60;
  shot: Shot = 'final';
  calm = false;
  skipped = false;
  drawing = false;
  mine: Verdict | null = null;
  private path: Pt[] = [[0, 0]];
  private plannedKm = 0;
  private run = 0;
  private speed = 0;
  private from: Cam = PLAN;
  private eye: Cam = PLAN;
  private headPitch = 0;
  private headRoll = 0;
  private engine = 1;
  private cam: Cam = PLAN;
  private endHeading = WEST;
  private fadeTo: (() => void) | null = null;
  private fadeT = 0;
  /** What the search view is centred on, km. It follows the route when it nears the edge of the screen. */
  private pan: Pt = [0, 0];

  constructor(private readonly p: Parts) {
    p.app.set(p.answer.plan);
    p.real.set(p.answer.fixes);
    p.straight.set([[0, 0], p.answer.truth]);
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
  steer(x: number, y: number, minStep = 0.35): void {
    if (this.phase !== 'plan' && this.phase !== 'rise') return;
    const last = this.path.at(-1)!;
    if (this.plannedKm >= TANK_KM - 1e-6 || Math.hypot(x - last[0], y - last[1]) < minStep) return;
    this.setPath([...this.path, [x, y]]);
  }

  /** Keyboard steering: one 2 km leg, up being away from you. */
  nudge(right: number, away: number): void {
    const last = this.path.at(-1)!;
    const [f, r] = [Math.sin(WEST), Math.cos(WEST)];
    this.steer(last[0] + 2 * (away * f + right * r), last[1] + 2 * (away * r - right * f), 0.1);
  }

  get boatAt(): { x: number; y: number } { return this.p.boat; }

  /** Strategy (a): spend the tank on a square around the last seen point. */
  searchLastSeen(): void {
    if ((this.phase !== 'plan' && this.phase !== 'rise') || this.run > 0.5) return;
    this.setPath(lastSeenSquare());
  }

  skip(): void {
    if (this.phase === 'climb' || this.phase === 'end') return;
    this.cut(() => {
      this.skipped = this.path.length < 2;
      if (this.path.length > 1) {
        this.setPath(this.plannedKm > 1 ? this.path : lastSeenSquare());
        this.run = this.plannedKm;
        this.mine = judge(this.path, this.p.answer.truth);
      }
      this.run = Math.max(this.run, 0);
      this.engine = 0;
      this.settleBoat();
      this.go('climb');
      this.t = this.calm ? 20 : 6.2;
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
      this.setPath(this.path);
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

  private setPath(pts: Pt[]): void {
    this.path = pts.length > 1 ? truncatePolyline(pts, TANK_KM) : pts;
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
      phase: this.phase, t: this.t, fuelKm: TANK_KM - this.run, plannedKm: this.plannedKm, hour: this.hour, alt: this.cam.alt,
      engine: this.engine, boatPitch: this.p.boat.pose.pitch, buoyLit: this.phase === 'end' || (this.phase === 'climb' && this.t > CUE.buoy),
      mine: this.mine, skipped: this.skipped,
    };
  }

  get hour(): number {
    return this.phase === 'climb' ? climbHour(this.t) : this.phase === 'end' ? 24 : 0;
  }

  /** The path of the sun through the story: the tank burns, and so does the day. */
  private get sunAlt(): number {
    if (this.phase === 'climb' || this.phase === 'end') {
      const t = this.phase === 'end' ? CLIMB_S + Math.min(this.t, 60) * 0.12 : this.t;
      return lerp(-6, -6.25, smooth(1, 24, t));
    }
    const burnt = this.run / TANK_KM;
    return lerp(7.6 - 1.2 * (this.phase === 'opening' ? ramp(0, 30, this.t) : 1), -6, burnt ** 1.12);
  }

  /** Moves the story on by dt seconds. With draw off nothing is rendered, for scripted fast-forwards. */
  step(dt: number, draw = true): void {
    dt = Math.min(dt, 0.1);
    this.time += dt;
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
    if (this.phase === 'rise' && this.t >= 6) this.go('plan');
    if (this.phase === 'dead' && this.t >= 4.0) this.calm ? this.cut(() => { this.go('climb'); this.t = 8; }) : this.go('climb');
    if (this.phase === 'climb' && this.t >= CLIMB_S) this.go('end');

    if (!draw) return;
    evening.set(this.sunAlt, this.cam);
    w.fade = (1 - ease(this.fadeT)) * (this.phase === 'opening' ? ease(this.t / 2.2) : 1);
    this.openSky();
    this.marks();
    const v: View = this.cam;
    w.look(v);
    this.p.strips.update(w.renderer);
    w.render(v, this.time);
  }

  /** Moves the boat along the drawn route, slowing to real speed as the last diesel goes. */
  private sail(dt: number): void {
    const active = this.phase === 'plan' || this.phase === 'run';
    const left = this.plannedKm - this.run;
    if (active && left > 0) {
      const full = this.plannedKm >= TANK_KM - 1e-3;
      const cruise = this.phase === 'run' ? 11 : 9;
      const want = Math.min(cruise, left * (full ? 1.25 : 3) + 0.0042);
      this.speed += (want - this.speed) * clamp(dt * 5);
      this.run = Math.min(this.plannedKm, this.run + Math.min(this.speed, want * 1.05) * dt);
      const at = this.p.judge.at(this.run);
      this.p.boat.x = at.x;
      this.p.boat.y = at.y;
      // On the last stretch the bow swings round to the light.
      this.p.boat.heading = full ? lerpAngle(at.heading, this.endHeading, smooth(2.5, 0.12, left)) : at.heading;
      if (full && this.phase === 'plan') this.go('run');
      if (full && left < 0.0035) {
        this.run = this.plannedKm;
        this.mine = judge(this.path, this.p.answer.truth);
        this.go('dead');
      }
    }
    // The engine coughs on the last drops, catches once, and stops.
    if (this.phase === 'dead') this.engine = this.t < 0.95 ? (Math.sin(this.t * 21) > 0.1 ? 0.75 : 0.1) : 0;
    this.p.world.seaU.uWake.value = this.phase === 'opening' ? 0.12 : this.phase === 'run' ? lerp(0.25, 0.95, clamp(left * 4)) : this.phase === 'dead' ? 0.25 * Math.exp(-this.t) : this.phase === 'climb' ? 0.02 : 0.4;
  }

  private eyeCam(dt: number): Cam {
    const { boat } = this.p;
    const m = boat.place(new THREE.Vector3());
    const e = new THREE.Vector3(0.05, 1.36, -1.72).applyMatrix4(m);
    // A head on a neck: follows the boat about half, and late.
    const k = clamp(dt * 3.2);
    this.headPitch += (boat.pose.pitch * 0.42 - this.headPitch) * k;
    this.headRoll += (-boat.pose.roll * 0.45 - this.headRoll) * k;
    const calm = this.calm ? 0.25 : 1;
    const t = this.time;
    const drift = 0.006 * Math.sin(t * 0.43) + 0.004 * Math.sin(t * 0.91 + 1);
    let look = -9.5;
    if (this.phase === 'opening') look = lerp(-7, -12.5, smooth(8.5, 13.5, this.t));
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
      case 'rise': return between(this.eye, plan, ease(this.t / 6), ease(this.t / 6) ** 6);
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
        const follow = smooth(0.0, 0.42, t);
        const chase: Cam = {
          x: lerp(this.pan[0], b.x, follow) - Math.sin(WEST) * dist, y: lerp(this.pan[1], b.y, follow) - Math.cos(WEST) * dist,
          alt, heading: WEST, pitch, roll: 0, fov: lerp(45, 54, t),
        };
        return low > 0 ? between(chase, this.eye, low) : chase;
      }
      case 'dead': return this.eye;
      case 'climb': return this.climb(this.t);
      case 'end': return this.climb(CLIMB_S + Math.min(this.t, 60) * 0.12);
    }
  }

  private climb(t: number): Cam {
    const { boat, answer } = this.p;
    const la = t <= CLIMB_S ? climbAlt(t) : Math.log(52_000) - Math.min(t - CLIMB_S, 8) * 0.004;
    const alt = Math.exp(la);
    const leave = smooth(0.2, 4.6, t);
    // What the camera looks at slides from the boat to the middle of the drift.
    const grown = climbHour(t) / 24;
    // First the middle of the drift, at the end the place where the buoy was.
    const near = smooth(23.2, CLIMB_S, t);
    const share = lerp(0.52 * grown, 0.86, near);
    const mid: Pt = [answer.truth[0] * share, answer.truth[1] * share];
    const s = smooth(Math.log(250), Math.log(5_500), la);
    const aim: Pt = [lerp(boat.x, mid[0], s), lerp(boat.y, mid[1], s)];
    let cam: Cam;
    if (this.shot === 'overhead') {
      cam = { x: aim[0], y: aim[1], alt, heading: lerpAngle(WEST, 0, s), pitch: lerp(-20, -88, smooth(4, 14, t)) * RAD, roll: 0, fov: 50 };
    } else if (this.shot === 'follow') {
      // Low and alongside the drift, then up at the very end.
      const h = climbHour(t) / 24;
      const p: Pt = [answer.truth[0] * h, answer.truth[1] * h];
      const lowAlt = Math.exp(curve([[0, Math.log(2)], [5, Math.log(300)], [9, Math.log(6_000)], [17, Math.log(26_000)], [24, Math.log(90_000)], [CLIMB_S, Math.log(70_000)]])(t));
      const u = smooth(18, 23, t);
      const q: Pt = [lerp(lerp(boat.x, p[0], s), mid[0], u), lerp(lerp(boat.y, p[1], s), mid[1], u)];
      const hd = lerpAngle(lerpAngle(WEST, 240 * RAD, smooth(6, 14, t)), 285 * RAD, u);
      const d = (lowAlt / 1000) / Math.tan(lerp(26, 36, u) * RAD);
      cam = { x: q[0] - Math.sin(hd) * d, y: q[1] - Math.cos(hd) * d, alt: lowAlt, heading: hd, pitch: lerp(-20, -28, u) * RAD, roll: 0, fov: 48 };
    } else if (this.shot === 'final') {
      // Up from the boat, round in front of the drift so the lights stream past underneath, over the
      // top into sunlight, then down again to the place where the buoy was.
      const near = smooth(23, CLIMB_S, t);
      // A phone held upright sees less to the sides, so the end is framed from further out.
      const tall = clamp((1 - aspect(this.p.world)) * 2);
      const a = Math.exp(finalAlt(t)) * (1 + 0.55 * tall * near);
      const front = smooth(8, 14.5, t) * (1 - smooth(16.5, 22.5, t));
      const h = climbHour(t) / 24;
      const low = smooth(Math.log(200), Math.log(20_000), Math.log(a));
      const hd = lerpAngle(lerpAngle(WEST, 252 * RAD, front), 290 * RAD, smooth(17, 23, t));
      const down = lerp(lerp(lerp(24, 30, low), 25, front), 37, near);
      const share = lerp(lerp(0.52, 0.80, front) * h, lerp(0.83, 0.60, tall), near);
      const at: Pt = [lerp(boat.x, answer.truth[0] * share, s), lerp(boat.y, answer.truth[1] * share, s)];
      const d = (a / 1000) / Math.tan(down * RAD);
      const side = d * 0.20 * clamp(aspect(this.p.world) - 1, 0, 1) * smooth(17, 23, t);
      cam = {
        x: at[0] - Math.sin(hd) * d - Math.cos(hd) * side, y: at[1] - Math.cos(hd) * d + Math.sin(hd) * side,
        alt: a, heading: hd, pitch: lerp(lerp(lerp(-15, -25.5, low), -19, front), -27.5, near) * RAD, roll: 0,
        fov: lerp(lerp(lerp(46, 47, low), 52, front), 48, near),
      };
    } else {
      const hd = lerpAngle(WEST, 287 * RAD, smooth(6, 22, t));
      const down = lerp(lerp(24, 30, smooth(Math.log(200), Math.log(60_000), la)), 29, near);
      const d = (alt / 1000) / Math.tan(down * RAD);
      const wide = clamp(aspect(this.p.world) - 1, 0, 1);
      const side = d * 0.20 * wide * smooth(12, 22, t);   // room for the words on the left
      aim[0] -= Math.cos(hd) * side;
      aim[1] += Math.sin(hd) * side;
      const pitch = lerp(lerp(-15, -25.5, smooth(Math.log(200), Math.log(60_000), la)), -22.5, near) * RAD;
      cam = { x: aim[0] - Math.sin(hd) * d, y: aim[1] - Math.cos(hd) * d, alt, heading: hd, pitch, roll: 0, fov: lerp(lerp(46, 47, smooth(3, 16, t)), 40, near) };
    }
    return leave < 1 ? between(this.eye, cam, leave) : cam;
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
    const [x, y] = after ? this.p.answer.truth.map((v) => v * 0.5) : this.pan;
    gap.x = lerp(this.cam.x + ahead * Math.sin(MOONWARD), x, above);
    gap.y = lerp(this.cam.y + ahead * Math.cos(MOONWARD), y, above);
    gap.inner = on * lerp(3, after ? 14 : 12, above);
    gap.outer = on * lerp(8, after ? 62 : 44, above);
  }

  /** Brightness and visibility of everything drawn on the water. */
  private marks(): void {
    const p = this.p;
    const w = p.world;
    const { alt } = this.cam;
    const g = 1 / w.exposure;
    const lift = 0.4 + alt * 0.0016;
    const after = this.phase === 'climb' || this.phase === 'end';
    const t = this.phase === 'end' ? CLIMB_S + this.t : this.phase === 'climb' ? this.t : 0;
    const high = smooth(250, 2500, alt);
    const px = w.renderHeight / 1080;
    for (const m of [p.judge, p.planned, p.app, p.real, p.straight, p.boatLight, p.lastSeen, p.buoy, p.particles]) m.u.uLift.value = lift;

    p.judge.mesh.visible = this.path.length > 1 && high > 0;
    p.judge.u.uTo.value = this.run;
    p.judge.u.uAlpha.value = p.planned.u.uAlpha.value = high;
    p.judge.u.uGain.value = g * lerp(1.5, 0.30, after ? smooth(6, 14, t) : 0);
    p.judge.u.uWidth.value = 2.4 * px;
    p.planned.mesh.visible = !after && this.path.length > 1 && high > 0;
    p.planned.u.uFrom.value = this.run;
    p.planned.u.uTo.value = this.plannedKm;
    p.planned.u.uGain.value = g;
    p.planned.u.uWidth.value = 1.9 * px;

    p.app.mesh.visible = after && t > CUE.plan;
    p.app.u.uTo.value = p.app.length * ease(ramp(CUE.plan, CUE.planEnd, t));
    p.app.u.uGain.value = g * 1.5;
    p.app.u.uWidth.value = 2.2 * px;
    p.real.mesh.visible = after && t > CUE.real;
    p.real.u.uTo.value = p.real.length * ease(ramp(CUE.real, CUE.buoy, t));
    p.real.u.uGain.value = g * 2.6;
    p.real.u.uWidth.value = 2.6 * px;
    p.straight.mesh.visible = false;

    p.strips.rt.texture.name = 'strips';
    const at = w.seaU.uChartAt.value as THREE.Vector4;
    at.set((p.strips.centre[0] - this.cam.x) * 1000, -(p.strips.centre[1] - this.cam.y) * 1000, 1 / (220 * 1000), smooth(900, 9000, alt) * g);
    (w.seaU.uStripA.value as THREE.Vector3).set(0.045, 0.072, 0.085).multiplyScalar(after ? lerp(0.62, 0.30, smooth(8, 14, t)) : 1);
    (w.seaU.uStripB.value as THREE.Vector3).set(0.10, 0.22, 0.25);

    const swarm = after && this.hour > 0;
    p.particles.group.visible = swarm;
    if (swarm) {
      const h = this.hour;
      p.particles.u.uStep.value = h;
      p.particles.u.uTail.value = lerp(0.35, 0.8, ramp(0, 10, h)) * (1 - 0.95 * smooth(20.0, 23.0, t));
      // Brightness follows how crowded the lights are on screen, so the middle never burns out to flat white.
      const kmPx = (2 * Math.tan((this.cam.fov * RAD) / 2) * (alt / 1000) * 1.7) / w.renderHeight;
      const area = Math.max(1, (h * 1.15) * (h * 1.0) * Math.PI);
      const perPx = (100_000 / area) * kmPx * kmPx;
      p.particles.u.uGain.value = g * clamp(0.55 / perPx, 0.016, 0.62) * lerp(1, 0.6, smooth(CUE.plan - 0.6, CUE.planEnd, t));
      p.particles.u.uTrace.value = lerp(0.07, 0.04, ramp(2, 24, h));
      p.particles.u.uSize.value = Math.max(1.4, 1.9 * px);
    }

    const far = smooth(500, 3000, alt);
    p.boatLight.mesh.visible = far > 0;
    (p.boatLight.u.uAt.value as THREE.Vector2).set(p.boat.x, p.boat.y);
    p.boatLight.u.uSize.value = 34 * px;
    p.boatLight.u.uGain.value = g * far * (after ? lerp(1.4, 0.35, smooth(8, 16, t)) : 2.0);
    p.lastSeen.mesh.visible = far > 0;
    p.lastSeen.u.uSize.value = 56 * px;
    p.lastSeen.u.uGain.value = g * far * 1.6;
    p.lastSeen.u.uRing.value = after ? 0 : (this.time * 0.42) % 1;
    p.buoy.mesh.visible = after && t > CUE.buoy;
    const q = t - CUE.buoy;
    p.buoy.u.uSize.value = 150 * px;
    p.buoy.u.uGain.value = g * 4.2 * (1 + 2.5 * Math.exp(-q * 2.4));
    p.buoy.u.uRing.value = q < 0 ? 0 : (q * 0.45) % 1;
    p.boat.u.uLamp.value = g * 2.6 * smooth(1.5, -5, w.sunAlt);
  }
}
