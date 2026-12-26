// The film as a list of shots: open water, the bow, the can; up over the search; the empty can; the other boat for a
// whole day and into the night; the same light from above; the app's search; and down to what was really there.
import * as THREE from 'three';
import type { Boat } from '../render/boat.ts';
import type { Buoy } from '../render/buoy.ts';
import { BOAT_META } from '../render/boat.ts';
import type { Point } from '../render/grade.ts';
import type { Glow, Specks, Strips, Track } from '../render/marks.ts';
import type { AboveLight } from '../render/above.ts';
import type { Shot, World } from '../render/world.ts';
import { TANK_KM, smoothDrawn, truncatePolyline, type Pt, type RoutePt } from '../model/track.ts';
import { judge, lastSeenSquare, type Answer, type Verdict } from './answer.ts';
import { clamp, curve, ease, lerp, lerpAngle, ramp, smooth } from './curves.ts';
import type { Daylight } from './light.ts';
import { DISSOLVE_S, type Beat, type Reveal } from './reveal.ts';
import type { Stage } from './stages.ts';

const RAD = Math.PI / 180;
export type Phase = 'opening' | 'rise' | 'plan' | 'run' | 'dead' | 'lost' | 'above' | 'dive' | 'end';

interface Cam { x: number; y: number; alt: number; heading: number; pitch: number; roll: number; fov: number }

/** Blends two cameras. Height moves by ratio, so 2 m to 50 km feels like one steady climb. */
function between(a: Cam, b: Cam, t: number, tGround = t): Cam {
  return {
    x: lerp(a.x, b.x, tGround), y: lerp(a.y, b.y, tGround),
    // By ratio, as a climb is felt. In a wave trough the eye can be below mean sea level, so count from 4 m under it.
    alt: Math.exp(lerp(Math.log(a.alt + 4), Math.log(b.alt + 4), t)) - 4,
    heading: lerpAngle(a.heading, b.heading, t), pitch: lerp(a.pitch, b.pitch, t), roll: lerp(a.roll, b.roll, t), fov: lerp(a.fov, b.fov, t),
  };
}

export interface Parts {
  world: World; boat: Boat; float: Buoy; daylight: Daylight; answer: Answer; reveal: Reveal; stage: Stage;
  /** The visitor's route, the part of it still to come, and the app's route. Only the second is ever drawn as a line. */
  judge: Track; planned: Track; app: Track; glow: Glow; strips: Strips;
  /** The runs as single lights, in the two shots where the page asks and where it answers. */
  specks: Specks;
}

/** What the page (text, sound) needs to know each frame. */
export interface Status {
  phase: Phase; t: number; fuelKm: number; plannedKm: number; beat: Beat | null; alt: number; engine: number; boatPitch: number;
  /** Hours the missing boat has been adrift, in its own shot. */
  hours: number;
  buoyLit: boolean; mine: Verdict | null; skipped: boolean;
  /** How many runs are drawn as lights in this shot, counted in the picture; null while there are none, or not all yet. */
  lights: number | null;
  /** The visitor is drawing a search of their own. */
  own: boolean;
  /** Height of the Sun, degrees. */
  sunAlt: number;
  /** Seconds since the last frame. */
  dt: number;
}

/** The three shots of the opening start at these seconds. The third begins close on the can and draws back to the seat. */
export const SHOTS = [0, 3, 6] as const;
/** Seconds into the third shot at which it draws back, and at which it rests. */
const BACK = [0.7, 3.0] as const;
const RISE_S = 4.6;
/** Vertical field of view from above: a longer lens, 48 degrees across on a wide screen. */
const LENS = 28.2;
/** Height of the Sun, degrees: opening and search, the empty can, the buoy. */
const SUN = { search: 5.4, dead: 7.5, end: 3.2 };

/** Heights against seconds. Slow while the boat can still be seen as a boat, then a steady gain, then a soft stop. */
const lift = (keys: readonly (readonly [number, number])[]): ((t: number) => number) => curve(keys.map(([t, m]) => [t, Math.log(m)]));
const riseAlt = lift([[0, 1.9], [0.8, 3.4], [1.6, 16], [2.3, 130], [2.9, 1_000], [3.35, 5_500], [3.8, 13_500], [RISE_S + 0.5, 21_000]]);
/** Between these heights, m, the picture passes from the sea close by to the view from above. */
const HANDOVER: Span = [3_000, 9_500];

type Span = readonly [number, number];
/** The missing boat's day, in seconds: its end, and when night has come. */
const LOST = { end: 15.0, night: 9.3 } as const;
const DIVE_S = 5.0;
/** The fall, as shares of the height it starts from in the first half, then metres. */
const fall = (from: number): ((t: number) => number) => lift([[0, from], [1.3, from * 0.78], [2.3, from * 0.42], [3.0, Math.min(3_800, from * 0.2)], [3.5, Math.min(520, from * 0.05)], [4.2, 18], [DIVE_S, 1.2]]);

/** "It was here": km across at the find, degrees down to it, how far from the middle it stands (left is minus), and the tilt up. */
const LOW = { wide: 16, down: 14.8, side: 0.09, raise: 3.9 } as const;

/** A phone while the page asks where you would look: how much closer it goes, how steeply it looks down, and how bright each light is. */
const PHONE = { wide: 0.22, down: 32, gain: 0.4 } as const;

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
  /** How far the view from above was turned to put the lamp where the boat's lamp stood, radians. */
  private readonly turned = { heading: 0, pitch: 0 };
  private fadeT = 0;
  private counted: { shot: string; n: number | null } = { shot: '', n: null };
  /** What the search view is centred on, km. It follows the route when it nears the edge of the screen. */
  private pan: Pt = [0, 0];
  /** The way your boat points, with the low Sun off its port bow, and the way the view over your own search faces. */
  private readonly bow: number;
  private readonly look: number;
  constructor(private readonly p: Parts) {
    [this.bow, this.look] = [p.stage.bow * RAD, p.stage.look * RAD];
    p.app.set(p.answer.plan);
    p.boat.heading = this.bow;
    [p.float.x, p.float.y] = p.answer.truth;
    this.cam = this.from = { x: 0, y: 0, alt: 2, heading: this.bow, pitch: 0, roll: 0, fov: 50 };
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
    const [f, r] = [Math.sin(this.look), Math.cos(this.look)];
    this.steer(last[0] + 2 * (away * f + right * r), last[1] + 2 * (away * r - right * f), 0.1, false);
  }

  get boatAt(): { x: number; y: number } { return this.p.boat; }
  /** The two lights once the real position shows, km: the real buoy, and the app's search boat where its search ended. */
  get found(): { buoy: Pt; boat: Pt } { const { x, y } = this.p.app.at(this.p.reveal.stopKm); return { buoy: this.p.answer.truth, boat: [x, y] }; }
  /** When the page asks where you would look. */
  get asksAt(): number { return this.p.reveal.at.ask; }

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
      this.go('above', DISSOLVE_S);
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

  /** Starts a phase, `t` seconds in. */
  private go(phase: Phase, t = 0): void {
    this.from = this.cam;
    const cameFrom = this.phase;
    this.phase = phase;
    this.t = t;
    const { boat } = this.p;
    // Through the match cut the missing boat is still in the picture.
    const still = phase === 'above' && cameFrom === 'lost' && t < DISSOLVE_S;
    boat.missing = phase === 'lost' || still;
    boat.away = !still && (phase === 'above' || phase === 'dive' || phase === 'end');
    if (phase === 'lost') [boat.x, boat.y, boat.heading] = [0, 0, this.boatTurn(0)];
    if (phase === 'dead') boat.heading = this.bow;
    if (phase === 'above') this.turned.heading = this.turned.pitch = 0;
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
      engine: this.engine, boatPitch: this.p.boat.pose.pitch, hours: this.phase === 'lost' ? this.p.stage.hours(this.t) : this.phase === 'above' && this.p.boat.u.uPaint.value > 0 ? this.p.answer.hours : 0,
      buoyLit: (this.beat?.marker ?? 0) > 0, mine: this.mine, skipped: this.skipped, lights: this.counted.n, own: this.own, sunAlt: this.p.world.sunAlt, dt: this.dt,
    };
  }

  /** What the answer is showing right now, or null before it starts. */
  get beat(): Beat | null {
    return this.phase === 'above' ? this.p.reveal.beat(this.t) : this.phase === 'dive' || this.phase === 'end' ? this.p.reveal.beat(1e3) : null;
  }

  private date(): Date {
    const { daylight, answer } = this.p;
    switch (this.phase) {
      case 'lost': return daylight.adrift(this.p.stage.hours(this.t), answer.hours);
      case 'above': return daylight.adrift(answer.hours, answer.hours);
      case 'dead': return daylight.morning(SUN.dead + 0.05 * this.t);
      case 'dive': return daylight.morning(lerp(-1.2, SUN.end, ease(this.t / DIVE_S)));
      case 'end': return daylight.morning(SUN.end + 0.012 * Math.min(this.t, 200));
      default: return daylight.morning(SUN.search);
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
    if (this.phase === 'dead' && this.t >= 5.0) this.own ? this.cut(() => this.go('above', DISSOLVE_S)) : this.go('lost');
    if (this.phase === 'lost' && this.t >= LOST.end) this.go('above');
    if (this.phase === 'above' && this.t >= this.p.reveal.at.dive) this.calm ? this.cut(() => this.go('end')) : this.go('dive');
    if (this.phase === 'dive' && this.t >= DIVE_S) this.go('end');
    this.sail(dt);
    if (this.phase === 'opening') boat.away = this.t < SHOTS[1];
    if (this.phase === 'above' && this.t >= DISSOLVE_S) boat.away = true;

    boat.fuel = 1 - this.run / TANK_KM;
    boat.float(w.ocean, this.time);
    float.on = this.phase === 'dive' || this.phase === 'end';
    if (float.on) float.float(w.ocean, this.time, dt);
    this.cam = this.camera(dt);
    // During the match cut two cameras run at once: on the boat, and far above it.
    let [low, high, mix] = [this.cam, this.cam, this.phase === 'opening' || this.phase === 'dead' || this.phase === 'lost' || this.phase === 'end' ? 0 : this.phase === 'above' ? 1 : smooth(Math.log(this.handover[0]), Math.log(this.handover[1]), Math.log(Math.max(this.cam.alt, 1)))];
    if (this.phase === 'above' && this.t < DISSOLVE_S) {
      low = this.lost(LOST.end + this.t, dt);
      this.pin(this.cam, this.lampAt(low));
      high = this.cam;
      mix = this.beat!.open;
    }
    if (!draw) return;
    this.p.daylight.set(this.date(), low);
    w.fade = 1 - ease(this.fadeT);
    const light = this.light();
    const shot: Shot = { low, high, light, mix, points: this.points(mix) };
    this.marks();
    this.p.strips.update(w.renderer);
    // Leaves the camera on the picture that shows, which is what the page's words are placed by.
    w.render(shot, this.time);
    w.look(this.cam);
    this.countLights();
  }

  /** Counts the lights once in each of the two shots, as soon as all are lit and the camera has come to rest. */
  private countLights(): void {
    const { at } = this.p.reveal;
    const shot = this.phase !== 'above' ? '' : this.t > at.ask + 0.7 && this.t < at.app - 0.3 ? 'ask' : this.t > at.marker + 0.6 ? 'here' : '';
    if (shot === this.counted.shot) return;
    const mine = this.counted = { shot, n: null as number | null };
    if (shot) this.p.specks.count(this.p.world.renderer, this.p.world.camera).then((n) => { mine.n = n; }, () => {});
  }

  /** One frame with everything in it, near and far, to get every shader ready and to time the graphics card. */
  trial(): Shot {
    const dark = (): Point => ({ x: 0.5, y: 0.5, gain: 0.001, size: 1 });
    const low: Cam = { x: 0, y: 0, alt: 2, heading: this.bow, pitch: -0.1, roll: 0, fov: 54 };
    return { low, high: this.overOwn([0, 0], 41, 0), light: { ...this.light(), glow: 0.5, lampI: 0.5 }, mix: 0.5, points: [dark(), dark()] };
  }

  /** Moves the boat along its route. */
  private sail(dt: number): void {
    const { boat, judge: track } = this.p;
    const moving = this.phase === 'plan' || this.phase === 'run' || (this.phase === 'rise' && this.t > 2.6);
    const left = this.plannedKm - this.run;
    if (moving && left > 0) {
      const cruise = this.own ? 12 : 16.5;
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
      // The camera goes round from the sunrise side to the sunset side. The boat turns with it, a little slower.
      boat.heading = this.boatTurn(this.t);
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
    // Start on the water after a cut. The change to the view from above and the end of the dive are not cuts.
    const cut = this.t < 0.05 && this.phase !== 'above' && this.phase !== 'end';
    if (cut || Math.abs(h - this.camWater) > 3) this.camWater = h;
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

  /** Close on the can, which stands to the right so that the words have the left. On a phone it stands in the middle, from further off. */
  private atCan(t: number): Cam {
    const { can } = BOAT_META;
    const k = this.calm ? 0 : t;
    const p = smooth(1.3, 0.6, aspect(this.p.world));
    return this.aboard([can.x + 0.30 - 0.010 * k - 0.12 * p, can.y + 0.47 - 0.008 * k + 0.16 * p, can.z - 1.02 + 0.022 * k - 0.55 * p], [can.x + lerp(0.235, 0.03, p), can.y + lerp(0.185, 0.10, p), can.z], 42);
  }

  /** The first screen at rest: the horizon, the Sun on the water, the bow and the whole can. */
  private resting(dt: number): Cam { return this.seat(dt, -7); }

  /** From the can back to the seat in the stern. Without moving pictures it starts there. */
  private drawBack(t: number, dt: number): Cam {
    const rest = this.resting(dt);
    const k = this.calm ? 1 : smooth(BACK[0], BACK[1], t);
    return k >= 1 ? rest : between(this.atCan(t), rest, k);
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
          const heading = this.p.stage.open * RAD;
          const go = (this.calm ? 0 : 7.5 * t + 0.5 * t * t) / 1000;
          const [x, y] = [0.9 + Math.sin(heading) * go, 0.55 + Math.cos(heading) * go];
          return { x, y, alt: this.water(x, y, dt, 2.2) + 1.15, heading: heading + 0.01 * t, pitch: -3.4 * RAD, roll: 0.012 * Math.sin(t * 1.3), fov: 52 };
        }
        return t < SHOTS[2] ? this.seat(dt, lerp(-6, -8, ramp(SHOTS[1], SHOTS[2], t))) : this.drawBack(t - SHOTS[2], dt);
      }
      case 'rise': {
        // Straight up and back, with the boat in the middle of the picture all the way.
        const la = riseAlt(t);
        const d = smooth(Math.log(12), Math.log(900), la);
        const h = lerpAngle(this.bow, this.look, smooth(1.2, RISE_S - 0.2, t));
        const end = this.overOwn([0, 0], 41, 0);
        // The horizon stays in the picture until the first clouds and the searched water take over.
        const cam = this.overAt([boat.x * (1 - d), boat.y * (1 - d)], Math.exp(la), h, 19, lerp(52, 42, d), 8);
        const c = between(this.from, cam, smooth(0.1, 1.6, t));
        // By the time the clouds come into view the camera looks down on them.
        const k = smooth(2.75, 3.9, t);
        return { ...between(c, end, smooth(3.3, RISE_S, t)), pitch: lerp(c.pitch, end.pitch, k), fov: lerp(c.fov, end.fov, k) };
      }
      case 'run': case 'plan': {
        const at: Pt = this.own ? this.pan : [0, 0];
        const glide = this.calm ? 0 : t + (this.phase === 'run' ? RISE_S : 0);
        const cam = this.overOwn(at, this.own ? 66 : 41, this.own ? 0 : glide);
        return this.phase === 'run' && this.from.alt > 2000 && !this.own ? between(this.overOwn(at, 41, RISE_S), cam, 1) : cam;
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

  /** The view over your own search, `wide` km across. */
  private overOwn(at: Pt, wide: number, t: number): Cam {
    return this.over(at, wide, this.look + 0.006 * t, 31 + 0.12 * t, LENS, 0.02, 1.5);
  }

  /** Bearing (degrees) along which the missing boat is seen: it starts on the sunrise side and ends past sunset. */
  private round(t: number): number {
    const [from, to] = this.p.stage.day;
    return lerp(from, to, smooth(1.2, 8.6, t) * (this.calm ? 0.6 : 1)) + 0.35 * Math.sign(to - from) * Math.max(0, t - 8);
  }

  /** The way the missing boat points, radians. */
  private boatTurn(t: number): number { return (this.round(t) - lerp(...this.p.stage.boat, smooth(0, 11, t))) * RAD; }

  /** One shot for the missing boat's whole day, round it at water level; then in the dark slowly towards its lamp. */
  private lost(t: number, dt: number): Cam {
    const { boat } = this.p;
    const look = this.round(t) * RAD;
    const push = this.calm ? 0 : smooth(LOST.night, LOST.end + 4, t);
    const r = lerp(lerp(9.2, 7.8, smooth(0, 9, t)), 6.7, push) / 1000;
    const x = boat.x - Math.sin(look) * r;
    const y = boat.y - Math.cos(look) * r;
    const cam: Cam = { x, y, alt: this.water(x, y, dt) + lerp(0.80, 1.05, smooth(6, 11, t)), heading: look - 1.5 * RAD, pitch: 1.0 * RAD, roll: 0.010 * Math.sin(this.time * 0.8), fov: 43 };
    if (t < 6) return cam;
    // Turned so that the lamp drifts towards the middle of the picture, a little right of it.
    const l = this.lamp();
    const [dx, dy] = [l.x - cam.x, l.y - cam.y];
    const aim = smooth(6, LOST.end, t) * 0.75;
    return { ...cam, heading: lerpAngle(cam.heading, Math.atan2(dx, dy) - 5.5 * RAD, aim), pitch: lerp(cam.pitch, Math.atan2(l.h - cam.alt, Math.hypot(dx, dy) * 1000) + 0.5 * RAD, aim) };
  }

  /** Where the missing boat's flame is: km east and north, metres up. */
  private lamp(): { x: number; y: number; h: number } {
    const { boat } = this.p;
    boat.place(new THREE.Vector3());
    const l = boat.u.uLampAt.value as THREE.Vector3;
    return { x: boat.x + l.x / 1000, y: boat.y - l.z / 1000, h: l.y };
  }

  /** Where that flame stands in a picture taken by `cam`, -1..1. */
  private lampAt(cam: Cam): THREE.Vector3 {
    const { world: w } = this.p;
    const l = this.lamp();
    w.look(cam);
    return w.place(l.x, l.y, l.h).project(w.camera);
  }

  /** Turns `cam` until the last seen point stands at `want` in its picture, and remembers by how much. */
  private pin(cam: Cam, want: THREE.Vector3): void {
    const { world: w } = this.p;
    const [h0, p0] = [cam.heading, cam.pitch];
    for (let i = 0; i < 5; i++) {
      w.look(cam);
      const q = w.place(0, 0).project(w.camera);
      const e = w.camera.projectionMatrix.elements;
      cam.heading += (q.x - want.x) / e[0];
      cam.pitch += (q.y - want.y) / e[5];
    }
    this.turned.heading = cam.heading - h0;
    this.turned.pitch = cam.pitch - p0;
  }

  /** The view from above ends 5 km over the find. After a miss the view stays wide, to show how far off the search was. */
  private get close(): boolean { return this.p.answer.app.found; }
  /** The last dive may start below the usual heights for changing the picture. Then it changes on the way down. */
  private get handover(): Span { return this.phase === 'dive' && this.close ? [900, 4_000] : HANDOVER; }
  /** 0..1, single lights instead of the glow: while the page asks where you would look, and again when the real position shows. */
  private lookFive(t: number): number {
    const { at } = this.p.reveal;
    return Math.max(smooth(at.ask - 0.5, at.ask + 0.6, t) * (1 - smooth(at.app - 0.3, at.app + 1.4, t)), smooth(at.stop - 0.2, at.marker + 0.4, t));
  }

  /** 0..1: how far the page is a phone held upright. */
  private get narrow(): number { return smooth(0.9, 0.6, aspect(this.p.world)); }

  /** 0..1: from the whole glow to the app's search. A phone stands still until the lights have gone, so that their number stays true. */
  private near(t: number): number { const { app } = this.p.reveal.at; return smooth(app - 1.6 + 1.3 * this.narrow, app + 2.6 - 0.5 * this.narrow, t); }
  /** 0..1: the phone's way in to the lights while the page asks. */
  private into(t: number): number { const { at } = this.p.reveal; return this.narrow * smooth(at.glow + 0.6, at.ask + 0.6, t); }

  /** Width (km) of the part of the glow that can be seen. */
  private get glowKm(): number {
    const { std } = this.p.glow.spread(24);
    return 4.2 * Math.max(...std);
  }

  private above(t: number): Cam {
    const { answer, reveal } = this.p;
    const { at } = reveal;
    const P = answer.predicted;
    const D = Math.max(answer.legKm, 24);
    const k = this.calm ? at.glow : t;
    const out = smooth(at.drift - 0.4, at.grown + 0.2, k);
    const near = this.near(t);
    const last = smooth(at.stop - 1.6, at.marker + 0.7, t);
    const glide = Math.max(0, k - at.grown);
    // On a phone the whole glow is a thumb wide, and its lights run together. While the page asks, the view goes in until they stand apart.
    const into = this.into(t);
    // Wide enough for the whole glow, which fills about 60% of the width, and slowly closer.
    const full = this.glowKm * lerp(1.22, 1.10, smooth(at.grown - 0.6, at.app, k));
    const wide = lerp(lerp(lerp(D * 0.46, full, out) * lerp(1, PHONE.wide, into), D * 1.24, near), answer.app.found ? D * 0.50 : 1.9 * this.offKm, last);
    const low = this.close ? last : 0;
    const boat = this.wayPoint(reveal.beat(t).appKm);
    const mid = lerp(0.60, 0.80, smooth(at.grown - 0.6, at.app, k));
    let f: Pt = [P[0] * lerp(0.02, mid, out), P[1] * lerp(0.02, mid, out)];
    // Its boat starts low on the left; keep it above the words.
    const ahead = lerp(0.34, 0.62, smooth(at.app + 1.5, at.stop, t));
    f = [lerp(f[0], lerp(boat[0], P[0], ahead), near), lerp(f[1], lerp(boat[1], P[1], ahead), near)];
    const shown = this.shown();
    f = [lerp(f[0], shown[0], last), lerp(f[1], shown[1], last)];
    // While the app searches, the view turns towards the side the day comes from.
    const turn = this.p.stage.turn * RAD * smooth(at.app - 0.5, at.marker + 1.5, t);
    const down = lerp(lerp(lerp(lerp(17, 18.5, out), PHONE.down, into), 19.5, near), this.close ? LOW.down : 25, last);
    // It ends looking along the way the boat came, so that the water it has searched lies in front of the find.
    const heading = lerpAngle(this.p.stage.drift * RAD + turn + 0.010 * glide, Math.atan2(P[0], P[1]) - 5 * RAD, low);
    const cam = this.over(f, low > 0 ? Math.exp(lerp(Math.log(D * 1.24), Math.log(LOW.wide), low)) : wide, heading, down, LENS, lerp(lerp(0.02, 0.0, near), LOW.side, low), lerp(lerp(lerp(0, 2.4, out), 4.6, near), this.close ? LOW.raise : 0, last));
    // Let go of the lamp's place in the picture slowly, once it moves.
    const hold = t < DISSOLVE_S ? 0 : 1 - smooth(DISSOLVE_S, at.grown - 1, t);
    return { ...cam, heading: cam.heading + this.turned.heading * hold, pitch: cam.pitch + this.turned.pitch * hold };
  }

  /** How far the real position lies from the one the app went to, km. */
  private get offKm(): number { const { truth, predicted } = this.p.answer; return Math.hypot(truth[0] - predicted[0], truth[1] - predicted[1]); }

  /** What the last view from above is centred on: the find. If there is none, the way from the app's search to the truth. */
  private shown(): Pt {
    const { answer } = this.p;
    return answer.app.found ? answer.truth : [lerp(answer.predicted[0], answer.truth[0], 0.55), lerp(answer.predicted[1], answer.truth[1], 0.55)];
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

  /** One falling move from the sky to the water at the real position, turning towards the sunrise. */
  private dive(t: number, dt: number): Cam {
    const { truth } = this.p.answer;
    const la = fall(this.from.alt)(t);
    const end = this.beside(t, dt);
    // First it looks up: the horizon comes into the picture from high above, and the day with it. Then it falls.
    const look = smooth(0, 1.7, t);
    // After a miss the view starts between the search and the truth, and moves over while it looks up.
    const [sx, sy] = this.shown();
    const over = smooth(0, 2.2, t);
    const h = lerpAngle(this.from.heading, end.heading, smooth(0.0, 2.6, t));
    const cam = this.overAt([lerp(sx, truth[0], over), lerp(sy, truth[1], over)], Math.exp(la), h, lerp(this.close ? LOW.down : -this.from.pitch / RAD, 14.5, look), lerp(LENS, end.fov, smooth(0.4, 3.6, t)), lerp(this.close ? LOW.raise : 0, 4.5, look));
    if (this.close) { const s = LOW.side * LOW.wide * (1 - look); cam.x -= Math.cos(h) * s; cam.y += Math.sin(h) * s; }
    return between(cam, end, smooth(Math.log(60), Math.log(1.5), la));
  }

  /** On the water, a few metres from the buoy, moving in slowly. The Sun comes up behind it to the right. */
  private beside(t: number, dt: number): Cam {
    const { truth } = this.p.answer;
    const k = this.calm ? 6 : t;
    const look = (this.p.stage.beside + 0.30 * Math.min(k, 40)) * RAD;
    const r = lerp(3.1, 1.75, smooth(DIVE_S - 0.5, DIVE_S + 14, k)) / 1000;
    // On a phone held upright the result stands at the top and the buttons at the foot: the buoy goes between them.
    const phone = smooth(0.9, 0.6, aspect(this.p.world));
    const x = truth[0] - Math.sin(look) * r;
    const y = truth[1] - Math.cos(look) * r;
    const alt = this.water(x, y, dt, 3, look) + lerp(0.62, 0.46, smooth(DIVE_S, DIVE_S + 14, k)) + 0.12 * phone;
    // The buoy rides waves higher than itself. The eyes follow it as far as is needed to keep all of it in the picture: in calm
    // water they hardly move. The band is in degrees up from the middle; on a phone it ends at the words and at the buttons.
    const at = Math.atan2(this.p.world.ocean.heightAt(truth[0] * 1000, -truth[1] * 1000, this.time) - alt, r * 1000) / RAD;
    const [mid, half] = [-1, lerp(11, 12.5, phone)];
    const seen = mid + half * Math.tanh((at + 3.6 + 3 * phone - mid) / half);
    return { x, y, alt, heading: look - 6.5 * RAD, pitch: (at - seen) * RAD, roll: 0, fov: 40 };
  }

  // ------------------------------------------------------------ what lies on the water
  /** Everything that gives light in the view from above. */
  private light(): AboveLight {
    const { answer, glow, reveal, world: w, strips } = this.p;
    const b = this.beat;
    const { at } = reveal;
    const t = this.phase === 'above' ? this.t : 1e3;
    const P = answer.predicted;
    const flicker = 1 + 0.05 * Math.sin(this.time * 9.1) + 0.04 * Math.sin(this.time * 23.7);
    const own = b ? 0 : 1;
    const five = b ? this.lookFive(t) : 0;
    this.single(five, t);
    let [strength, lampI, lamp]: [number, number, Pt] = [0, 0, [0, 0]];
    if (b) {
      const step = (b.hour / answer.hours) * 24;
      if (b.glow > 0) {
        glow.update(w.renderer, Math.max(step, 0.4));
        const u = w.above.u;
        u.uDrift.value = glow.rt.texture;
        (u.uDriftAt.value as THREE.Vector4).set(glow.at.x, glow.at.y, 1 / (2 * glow.at.half), 1);
      }
      // Two lights on the water at once would fight: the glow steps back while the app works, and again for the find.
      strength = b.glow * lerp(1.35, 1, smooth(at.drift + 1, at.grown, t)) * lerp(1, 0.55, smooth(at.app - 0.4, at.app + 3, t)) * lerp(1, 0.32, smooth(at.stop + 0.3, at.marker + 0.6, t));
      if (five > 0) strength = lerp(strength, b.glow * lerp(1, 0.46, smooth(at.stop - 0.2, at.marker + 0.6, t)) * (this.phase === 'dive' ? 1 - 0.7 * smooth(0.1, 0.5, this.t / DIVE_S) : 1), five);
      lamp = b.marker > 0 ? answer.truth : this.leadAt(b.hour);
      lampI = flicker * (b.marker > 0 ? 1.15 * b.marker : b.light);
    }
    // The searched water: where it is, and how much of it shows.
    [strips.centre[0], strips.centre[1]] = b ? [P[0] / 2, P[1] / 2] : this.pan;
    strips.to[0] = b ? 0 : this.run;
    strips.to[1] = b ? b.appKm : 0;
    w.above.u.uSearched.value = strips.rt.texture;
    (w.above.u.uSearchedAt.value as THREE.Vector3).set(...strips.centre, 1 / 220);
    // The Sun is up when you leave the water, and falls behind you as you turn; it comes up again for the last dive.
    const rising = this.phase === 'dive' ? this.t / DIVE_S : 0;
    const leaving = this.phase === 'rise' ? 1 - smooth(3.0, RISE_S, this.t) : 0;
    return {
      glow: strength, lamp, lampI, boat: [0, 0], boatI: 0, own, pool: this.pan, cut: [1, 1], look: five,
      dawn: b ? lerp(b.dawn, 0.95, smooth(0, 0.5, rising)) : lerp(0.34, 0.75, leaving), sunrise: b ? smooth(0.0, 0.42, rising) : leaving * 0.4,
      gap: b ? [0, 0, ...this.opened(t)] : [...this.pan, ...this.pan], gapSize: b ? [answer.legKm * 0.15, answer.legKm * 0.40] : [13, 27],
    };
  }

  /** The runs as single lights: all of them in two shots, a few dim ones while the app searches. */
  private single(five: number, t: number): void {
    const s = this.p.specks;
    const { at } = this.p.reveal;
    const few = this.phase === 'above' ? smooth(at.app - 0.3, at.app + 1.4, t) * 0.03 : 0;
    s.u.uMany.value = Math.max(few, five >= 0.999 ? 1.02 : five * five);
    s.u.uGain.value = lerp(1, PHONE.gain, this.into(t) * (1 - this.near(t))) * lerp(0.6, lerp(1.9, 1.25, smooth(at.stop - 0.2, at.marker + 0.6, t)), five) * (this.phase === 'dive' ? 1 - smooth(0.1, 0.5, this.t / DIVE_S) : 1);
    s.mesh.visible = (this.phase === 'above' || this.phase === 'dive') && s.u.uMany.value > 0 && s.u.uGain.value > 0;
  }

  /** The clouds are opened from the last seen point to here: to the model's answer, and after a miss on to the truth. */
  private opened(t: number): Pt {
    const { answer, reveal } = this.p;
    const k = answer.app.found ? 0 : smooth(reveal.at.stop - 1.6, reveal.at.marker, t);
    return [lerp(answer.predicted[0], answer.truth[0], k), lerp(answer.predicted[1], answer.truth[1], k)];
  }

  /** The two single lights as points on the picture: the missing boat's, and the search boat's. */
  private points(mix: number): [Point, Point] {
    const { world: w, boat, answer } = this.p;
    const off = (): Point => ({ x: 0, y: 0, gain: 0, size: 1 });
    const out: [Point, Point] = [off(), off()];
    const b = this.beat;
    const put = (i: 0 | 1, x: number, y: number, h: number, gain: number, size = 1): void => {
      const q = w.place(x, y, h).project(w.camera);
      if (q.z < 1 && gain > 0) out[i] = { x: q.x * 0.5 + 0.5, y: q.y * 0.5 + 0.5, gain, size };
    };
    const flicker = 1 + 0.05 * Math.sin(this.time * 9.1) + 0.04 * Math.sin(this.time * 23.7);
    const night = smooth(1.5, -5, w.sunAlt);
    if (this.phase === 'lost') {
      const l = this.lamp();
      w.look(this.cam);
      put(0, l.x, l.y, l.h, 0.50 * night * flicker, 1.5);
    } else if (this.phase === 'above' && b) {
      w.look(this.cam);
      if (b.marker > 0) put(0, ...answer.truth, 0, 1.15 * b.marker * flicker, 1);
      else if (b.light > 0) put(0, ...this.leadAt(b.hour), 0, lerp(0.50, 1, b.open) * b.light * flicker, lerp(1.5, 1, b.open));
      if (b.app !== 'waiting') { const a = this.p.app.at(b.appKm); put(1, a.x, a.y, 0, smooth(0, 0.6, this.t - this.p.reveal.at.app)); }
    } else if (this.phase === 'dive') {
      w.look(this.cam);
      put(0, ...answer.truth, 0, 1.15 * smooth(120, 1_600, this.cam.alt) * flicker, 1);
      const a = this.p.app.at(b!.appKm);
      put(1, a.x, a.y, 0, this.close ? smooth(700, 3_600, this.cam.alt) : smooth(1_500, 9_000, this.cam.alt));
    } else if (this.phase === 'rise' || this.phase === 'run' || this.phase === 'plan') {
      // Your boat, once it is too small to be seen as a boat.
      w.look(this.cam);
      put(1, boat.x, boat.y, 0, smooth(180, 900, this.cam.alt) * lerp(0.7, 1.1, mix));
    }
    return out;
  }

  /** The line the visitor has drawn and not yet sailed, and the flame on the missing boat. */
  private marks(): void {
    const { planned, world: w, boat } = this.p;
    planned.mesh.visible = this.phase === 'plan' && this.path.length > 1;
    planned.u.uLift.value = 60;
    planned.u.uFrom.value = this.run;
    planned.u.uTo.value = this.plannedKm;
    planned.u.uGain.value = 0.10;
    planned.u.uWidth.value = (1.8 * w.renderHeight) / 1080;
    // Lit from dusk on, and drawn for the exposure of the hour.
    const on = this.phase === 'lost' || (this.phase === 'above' && this.t < DISSOLVE_S);
    boat.u.uLamp.value = on ? (0.62 / w.exposure) * smooth(1.5, -5, w.sunAlt) * (1 + 0.05 * Math.sin(this.time * 9.1) + 0.04 * Math.sin(this.time * 23.7)) : 0;
  }

  /** The missing boat's place after some hours, along the model's best path. */
  private leadAt(hour: number): Pt {
    const d = this.p.answer.drift;
    const f = clamp((hour / this.p.answer.hours) * (d.length - 1), 0, d.length - 1 - 1e-6);
    const i = Math.floor(f);
    return [lerp(d[i][0], d[i + 1][0], f - i), lerp(d[i][1], d[i + 1][1], f - i)];
  }
}
