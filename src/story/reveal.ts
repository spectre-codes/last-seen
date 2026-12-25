// The answer, told in steps after the camera has climbed and almost stopped: one light, thirty, all of them,
// the line round half, the app's search, the real position, the real path. Seconds count from the start of the climb.
import type { Answer } from './answer.ts';
import { clamp, curve, ease, lerp, ramp, smooth } from './curves.ts';

/** Two ways to tell steps 2 to 4. 'clock': the 24 hours pass once and more runs join. 'passes': they pass three times. */
export type Telling = 'clock' | 'passes';

/** The camera has climbed by now and only creeps from here. */
export const STILL = 14.6;
const ONE = 4.2;
const FEW_RUNS = 30;

export interface Beat {
  /** Model hour of each layer. */
  one: number; few: number; all: number;
  /** 0..1: the thirty setting off, the rest appearing, the line round half being drawn. */
  join: number; show: number; line: number;
  /** Brightness left to the runs once the search starts. */
  dim: number;
  /** Km the app's boat has run, and whether it is running, stopped by finding, or out of diesel. */
  appKm: number; app: 'waiting' | 'running' | 'found' | 'dry';
  /** 0..1: the orange marker and the real track. */
  marker: number; real: number;
  caption: string;
  result: boolean;
}

export class Reveal {
  readonly few = FEW_RUNS;
  readonly at: Record<'one' | 'few' | 'all' | 'grown' | 'line' | 'dim' | 'app' | 'square' | 'stop' | 'marker' | 'real' | 'result' | 'end', number>;
  /** Where the app's boat ends: at the find, or when the tank is empty. */
  readonly stopKm: number;
  readonly found: boolean;
  private readonly km: (t: number) => number;
  private readonly clock: (t: number) => number;

  constructor(private readonly a: Answer, readonly telling: Telling, private readonly tankKm: number) {
    this.found = a.app.reachKm !== null;
    this.stopKm = a.app.reachKm ?? tankKm;
    const one = STILL + 0.2;
    const passes = telling === 'passes';
    const few = one + ONE + (passes ? 0.5 : 0);
    const all = few + (passes ? 5.0 : 5.2);
    const grown = one + 17.2;
    const line = grown + 0.5;
    const dim = line + 4.2;
    const app = dim + 1.4;
    const leg = Math.min(a.legKm, this.stopKm);
    const square = app + clamp(leg / 13, 1.6, 6.5);
    const stop = square + (this.stopKm - leg) / 3.8;
    const marker = stop + (this.found ? 1.0 : 2.6);
    const real = marker + (this.found ? 1.6 : 1.2);
    const result = real + 2.9;
    this.at = { one, few, all, grown, line, dim, app, square, stop, marker, real, result, end: result + 1.6 };
    this.km = curve([[app, 0], [app + 0.9, leg * 0.07], [square, leg], ...(this.stopKm > leg + 0.5 ? [[stop, this.stopKm] as const] : [])]);
    this.clock = curve([[one, 0], [one + 0.9, 0.75], [few, 5.6], [all, 12.6], [grown - 1, 23.4], [grown, a.hours]]);
  }

  get hours(): number { return this.a.hours; }

  beat(t: number): Beat {
    const { at, a } = this;
    const H = a.hours;
    const pass = (from: number, to: number): number => H * lerp(ramp(from, to, t), ease(ramp(from, to, t)), 0.55);
    const once = this.clock(t);
    const p = this.telling === 'passes';
    const one = p ? (t < at.few - 0.25 ? pass(at.one, at.one + ONE) : t < at.all - 0.25 ? pass(at.few, at.all - 0.5) : pass(at.all, at.grown)) : once;
    const app = t < at.app ? 'waiting' : t < at.stop ? 'running' : this.found ? 'found' : 'dry';
    return {
      one, few: p ? (t < at.all - 0.25 ? pass(at.few, at.all - 0.5) : H) : once, all: p ? pass(at.all, at.grown) : once,
      join: p ? (t >= at.few ? 1 : 0) : ramp(at.few, at.few + 2.6, t), show: p ? (t >= at.all ? 1 : 0) : ramp(at.all, at.all + 5.5, t),
      line: ease(ramp(at.line, at.line + 2.0, t)), dim: lerp(1, 0.33, smooth(at.dim, at.dim + 1.4, t)),
      appKm: t < at.app ? 0 : Math.min(this.stopKm, this.km(t)), app,
      marker: ramp(at.marker, at.marker + 0.5, t), real: ease(ramp(at.real, at.result - 0.5, t)),
      caption: this.caption(t), result: t >= at.result,
    };
  }

  private caption(t: number): string {
    const { at, a } = this;
    if (t < at.few) return '';
    if (t < at.grown) return 'It could be any of these.';
    if (t < at.line) return '';
    if (t < at.dim + 0.6) return 'Half of the possible positions are inside this line.';
    if (t < at.app) return '';
    if (t < at.square) return `Straight out, ${Math.min(a.legKm, this.tankKm).toFixed(0)} km.`;
    if (t < at.stop) return 'Then a widening square.';
    if (this.found) return t >= at.marker && t < at.result - 0.5 ? 'Found.' : '';
    return t < at.result - 0.5 ? 'The diesel runs out. Not found.' : '';
  }
}
