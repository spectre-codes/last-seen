// The evening. The Sun, Moon, Venus and stars are where they really were at that place on that date;
// the story only chooses the minute, by asking for a height of the Sun.
import * as THREE from 'three';
import type { World } from '../render/world.ts';
import { curve, lerp, smooth } from './curves.ts';
import { heavens, whenSunAt } from './ephemeris.ts';

// How a camera would expose each stage of dusk, as log2. Low: on the water. High: with the sunlit air in frame.
const LOW = curve([[-14, 14.6], [-10, 12.6], [-8, 11.1], [-6, 9.15], [-3, 6.35], [0, 4.25], [4, 3.2], [9, 2.75]]);
const HIGH = curve([[-14, 8.3], [-12, 7.9], [-9, 6.7], [-6, 5.8], [-3, 5.0], [0, 4.1], [4, 3.2], [9, 2.75]]);

export class Evening {
  private readonly from: number;
  private readonly to: number;
  private readonly top = 12;
  private readonly bottom = -14;
  private last = NaN;

  constructor(private readonly world: World, sceneTime: string, private readonly lat: number, private readonly lon: number) {
    const near = new Date(sceneTime.replace(/Z$/, ':00Z'));
    this.from = whenSunAt(this.top, near, lat, lon).getTime();
    this.to = whenSunAt(this.bottom, near, lat, lon).getTime();
  }

  /** The moment the Sun is about `alt` degrees up. It sinks almost evenly here. */
  date(alt: number): Date {
    return new Date(lerp(this.from, this.to, (this.top - alt) / (this.top - this.bottom)));
  }

  set(sunAlt: number, altM: number): void {
    const w = this.world;
    if (Math.abs(sunAlt - this.last) > 0.004 || Number.isNaN(this.last)) {
      this.last = sunAlt;
      w.setHeavens(heavens(this.date(sunAlt), this.lat, this.lon));
    }
    const s = w.sunAlt;
    const high = smooth(Math.log(4_000), Math.log(90_000), Math.log(Math.max(altM, 1)));
    w.exposure = 2 ** lerp(LOW(s), HIGH(s), high);
    const dusk = smooth(1, -7, s);
    w.grade.final.u.uBalance.value.set(lerp(1, 0.84, dusk), lerp(1, 0.98, dusk), lerp(1, 1.22, dusk));
    w.starGain((0.16 * smooth(-1.5, -9, s) + 0.5 * high * smooth(4, -6, s)) / w.exposure, 0.2 / w.exposure);
    w.seaU.uMoonLight.value.setScalar((0.0022 * smooth(0, -8, s)) / w.exposure);
  }
}

export const AMBER = new THREE.Vector3(1.0, 0.235, 0.045);
