// The answer seen from above, told in steps. Seconds count from the match cut: the lamp stays while the sea changes
// round it, it drifts for 24 hours, what we cannot know grows as a glow, the app searches, and the real position shows.
import type { Answer } from './answer.ts';
import { clamp, curve, ease, lerp, ramp, smooth } from './curves.ts';

/** How long the match cut takes, seconds. */
export const DISSOLVE_S = 1.9;

export interface Beat {
  /** Model hour the light and the glow have reached. */
  hour: number;
  /** 0..1: how far the picture has changed from the boat to the sea far below. */
  open: number;
  /** 0..1: the glow showing, and how bright the drifting light is. It goes out as the glow takes its place. */
  glow: number; light: number;
  /** Km the app's boat has run, and whether it is running, stopped by finding, or out of diesel. */
  appKm: number; app: 'waiting' | 'running' | 'found' | 'dry';
  /** 0..1: the real position showing. */
  marker: number;
  /** 0..1: the coming day, cold. It starts with the app's search. */
  dawn: number;
  caption: string;
  /** Which large number is up. */
  number: 'none' | 'diesel' | 'drift';
}

export class Reveal {
  readonly at: Record<'drift' | 'grown' | 'glow' | 'ask' | 'app' | 'square' | 'stop' | 'marker' | 'dive', number>;
  /** Where the app's boat ends: at the find, or when the tank is empty. */
  readonly stopKm: number;
  readonly found: boolean;
  private readonly km: (t: number) => number;
  private readonly clock: (t: number) => number;
  private readonly hoursLine: string;

  constructor(a: Answer, readonly tankKm: number, private readonly under = '', private readonly specks = false) {
    this.found = a.app.reachKm !== null;
    this.stopKm = a.app.reachKm ?? tankKm;
    const drift = DISSOLVE_S + 0.2;
    const grown = drift + 4.7;
    const glow = grown + 1.7;
    const ask = glow + 2.7;
    const app = ask + (specks ? 3.0 : 2.2);
    const leg = Math.min(a.legKm, this.stopKm);
    const square = app + clamp(leg / 8.8, 2.4, 7.6);
    const stop = square + (this.stopKm - leg) / 8;
    const marker = stop + (this.found ? 1.2 : 2.0);
    this.at = { drift, grown, glow, ask, app, square, stop, marker, dive: marker + (specks ? 3.2 : 1.9) };
    this.km = curve([[app, 0], [app + 0.9, leg * 0.07], [square, leg], ...(this.stopKm > leg + 0.5 ? [[stop, this.stopKm] as const] : [])]);
    this.clock = curve([[drift, 0], [drift + 0.9, a.hours * 0.09], [grown - 0.9, a.hours * 0.93], [grown, a.hours]]);
    this.hoursLine = `${Math.round(a.hours)} hours. The model says ${a.legKm.toFixed(0)} km.`;
  }

  beat(t: number): Beat {
    const { at } = this;
    const app = t < at.app ? 'waiting' : t < at.stop ? 'running' : this.found ? 'found' : 'dry';
    return {
      hour: t <= at.drift ? 0 : this.clock(Math.min(t, at.grown)),
      open: smooth(0, DISSOLVE_S, t),
      glow: ease(ramp(at.drift + 1.0, at.drift + 3.6, t)), light: 1 - ease(ramp(at.grown - 1.2, at.grown + 0.9, t)),
      appKm: t < at.app ? 0 : Math.min(this.stopKm, this.km(t)), app,
      marker: ramp(at.marker, at.marker + 0.5, t),
      dawn: lerp(0.04, this.specks ? 0.13 : 0.42, smooth(at.app, at.marker + 0.4, t)),
      caption: this.caption(t),
      number: t >= at.marker || t < at.app - 0.3 ? 'none' : 'diesel',
    };
  }

  private caption(t: number): string {
    const { at } = this;
    if (t < at.grown - 0.9) return t > at.drift + 0.4 && t < at.grown - 1.6 ? this.under : '';
    if (t < at.glow) return this.hoursLine;
    if (t < at.ask) return 'It could be anywhere in this glow.';
    if (t < at.app - 0.1) return 'Where would you look now?';
    if (t < at.stop - 0.1) return 'The app searches. Same boat. Same diesel.';
    if (t < at.marker) return this.found ? 'Found.' : 'The tank is empty.';
    return this.found ? 'It was here.' : 'We did not find it. It was here.';
  }
}
