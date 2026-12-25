// The answer seen from above, told in steps. Seconds count from the match cut: the lamp becomes a light, the light
// drifts for 24 hours, what we cannot know grows round it as a glow, the app searches, and the real position shows.
import type { Answer } from './answer.ts';
import { clamp, curve, ease, ramp } from './curves.ts';

export interface Beat {
  /** Model hour the light and the glow have reached. */
  hour: number;
  /** 0..1: the lamp drawing in to a point, the glow showing, the line round half being drawn. */
  open: number; glow: number; line: number;
  /** 0..1: brightness of the drifting light. It fades as the glow takes its place. */
  light: number;
  /** Km the app's boat has run, and whether it is running, stopped by finding, or out of diesel. */
  appKm: number; app: 'waiting' | 'running' | 'found' | 'dry';
  /** 0..1: the real position, and everything else stepping back for it. */
  marker: number; dim: number;
  caption: string;
  /** Which large number is up. */
  number: 'none' | 'diesel' | 'drift';
}

export class Reveal {
  readonly at: Record<'drift' | 'grown' | 'line' | 'ask' | 'say' | 'app' | 'square' | 'stop' | 'marker' | 'dive', number>;
  /** Where the app's boat ends: at the find, or when the tank is empty. */
  readonly stopKm: number;
  readonly found: boolean;
  private readonly km: (t: number) => number;
  private readonly clock: (t: number) => number;
  private readonly hoursLine: string;

  constructor(a: Answer, readonly tankKm: number) {
    this.found = a.app.reachKm !== null;
    this.stopKm = a.app.reachKm ?? tankKm;
    const drift = 0.7;
    const grown = drift + 5.0;
    const line = grown + 3.3;
    const ask = line + 2.3;
    const say = ask + 1.9;
    const app = say + 0.5;
    const leg = Math.min(a.legKm, this.stopKm);
    const square = app + clamp(leg / 19, 1.6, 5);
    const stop = square + (this.stopKm - leg) / 4.2;
    const marker = stop + (this.found ? 1.0 : 1.9);
    this.at = { drift, grown, line, ask, say, app, square, stop, marker, dive: marker + 1.7 };
    this.km = curve([[app, 0], [app + 0.7, leg * 0.08], [square, leg], ...(this.stopKm > leg + 0.5 ? [[stop, this.stopKm] as const] : [])]);
    this.clock = curve([[drift, 0], [drift + 0.8, a.hours * 0.09], [grown - 0.9, a.hours * 0.93], [grown, a.hours]]);
    this.hoursLine = `${Math.round(a.hours)} hours. ${a.legKm.toFixed(0)} km.`;
  }

  beat(t: number): Beat {
    const { at } = this;
    const app = t < at.app ? 'waiting' : t < at.stop ? 'running' : this.found ? 'found' : 'dry';
    return {
      hour: t <= at.drift ? 0 : this.clock(Math.min(t, at.grown)),
      open: ease(ramp(0, 0.85, t)), glow: ease(ramp(at.drift + 0.9, at.drift + 3.4, t)), line: ease(ramp(at.line - 0.1, at.line + 1.3, t)),
      light: 1 - ease(ramp(at.grown + 0.5, at.grown + 2.2, t)),
      appKm: t < at.app ? 0 : Math.min(this.stopKm, this.km(t)), app,
      marker: ramp(at.marker, at.marker + 0.35, t), dim: ease(ramp(at.marker - 0.05, at.marker + 0.35, t)) * (1 - ease(ramp(at.marker + 1.3, at.dive + 0.6, t))),
      caption: this.caption(t),
      number: t >= at.marker ? 'drift' : t >= at.app - 0.3 ? 'diesel' : 'none',
    };
  }

  private caption(t: number): string {
    const { at } = this;
    if (t < at.grown - 1.0) return '';
    if (t < at.grown + 1.0) return this.hoursLine;
    if (t < at.line) return 'It could be anywhere in this glow.';
    if (t < at.ask) return 'Half the runs end inside this line.';
    if (t < at.say) return 'Where would you look now?';
    if (t < at.stop - 0.1) return 'The app searches. Same boat. Same diesel.';
    if (t < at.marker) return this.found ? 'Found.' : 'The tank is empty.';
    return this.found ? 'It was here.' : 'We did not find it. It was here.';
  }
}
