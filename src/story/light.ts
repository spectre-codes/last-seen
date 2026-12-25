// The evening. The Sun, Moon, Venus and stars are where they really were at that place on that date;
// the story only chooses the minute, by asking for a height of the Sun.
import * as THREE from 'three';
import { xyKmToLatlon } from '../model/geo.ts';
import type { World } from '../render/world.ts';
import { curve, lerp, smooth } from './curves.ts';
import { heavens, moonlight, whenSunAt } from './ephemeris.ts';

// How a camera would expose each stage of dusk, as log2. Low: on the water. High: with the sunlit air in frame.
const LOW = curve([[-14, 14.6], [-10, 12.6], [-8, 11.6], [-6, 10.6], [-3.3, 8.4], [-1.5, 6.4], [0, 4.7], [4, 3.2], [9, 2.75]]);
const HIGH = curve([[-14, 9.0], [-12, 8.5], [-9, 7.0], [-6, 7.2], [-3.3, 6.55], [-1.5, 5.5], [0, 4.6], [4, 3.2], [9, 2.75]]);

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

  set(sunAlt: number, cam: { x: number; y: number; alt: number; pitch: number }): void {
    const w = this.world;
    // 200 km of travel tips the sky by almost two degrees, so the sky is worked out for where the camera is.
    const key = sunAlt + cam.x * 0.009;
    if (!(Math.abs(key - this.last) < 0.004)) {
      this.last = key;
      const [lat, lon] = xyKmToLatlon(cam.x, cam.y, this.lat, this.lon);
      const h = heavens(this.date(sunAlt), lat, lon);
      w.setHeavens(h);
      // In the same units as sunlight. For this evening's thin crescent it is far too little to see on the water.
      w.seaU.uMoonLight.value.setScalar(moonlight(h.moonLit) * Math.max(0, h.moon.y));
    }
    const s = w.sunAlt;
    // Looking straight down there is no bright air in the picture, and a camera opens up.
    const high = smooth(Math.log(4_000), Math.log(90_000), Math.log(Math.max(cam.alt, 1))) * smooth(-0.95, -0.55, cam.pitch);
    const down = smooth(-0.30, -0.95, cam.pitch) * smooth(120, 2500, cam.alt);
    // Low over the water and looking down, there is only dark sea in the frame.
    const over = smooth(-0.18, -0.75, cam.pitch) * smooth(12, 120, cam.alt) * (1 - smooth(1_500, 14_000, cam.alt));
    w.exposure = 2 ** (lerp(LOW(s), HIGH(s), high) + down * lerp(0.35, 1.0, smooth(0, -6, s)) + over * 0.7);
    const dusk = smooth(1.5, -4, s);
    w.grade.final.u.uBalance.value.set(lerp(1, 0.72, dusk), lerp(1, 1.0, dusk), lerp(1, 1.08, dusk));
    w.grade.final.u.uVignette.value = lerp(0.42, 0.22, dusk);
    w.starGain((0.16 * smooth(-1.5, -9, s) + 1.3 * high * smooth(4, -6, s)) / w.exposure, 0.2 / w.exposure);
  }
}

export const AMBER = new THREE.Vector3(1.0, 0.235, 0.045);
