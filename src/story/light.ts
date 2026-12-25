// The light. The Sun, Moon, Venus and stars are where they really were at that place and moment; the story only
// chooses the moment. At sea level a photographed sky stands in front of the computed one, turned to the real Sun.
import * as THREE from 'three';
import { xyKmToLatlon } from '../model/geo.ts';
import type { SkyName } from '../render/photo.ts';
import type { World } from '../render/world.ts';
import { curve, lerp, smooth } from './curves.ts';
import { heavens, moonlight, whenSunAt } from './ephemeris.ts';

// How a camera would expose each height of the Sun, as log2. Low: on the water. High: with the sunlit air in frame.
const LOW = curve([[-18, 14.8], [-14, 13.6], [-10, 11.6], [-8, 10.6], [-6, 9.6], [-3.3, 8.2], [-1.5, 6.4], [0, 5.0], [4, 3.5], [9, 2.85], [30, 1.75], [70, 1.35]]);
const HIGH = curve([[-14, 9.0], [-12, 8.5], [-9, 7.0], [-6, 7.2], [-3.3, 6.55], [-1.5, 5.5], [0, 4.6], [4, 3.2], [9, 2.6], [15, 2.2], [40, 1.6]]);
/** How bright the photographed sky stands in the picture: mean sky times exposure. */
const SKY = curve([[-10, 0.10], [-6, 0.17], [-2, 0.26], [3, 0.34], [12, 0.42], [40, 0.50]]);

export class Evening {
  private readonly from: number;
  private readonly to: number;
  private readonly top = 24;
  private readonly bottom = -14;
  private last = NaN;
  /** The Sun's bearing, radians. */
  sunAz = 0;

  constructor(private readonly world: World, sceneTime: string, private readonly lat: number, private readonly lon: number) {
    const near = new Date(sceneTime.replace(/Z$/, ':00Z'));
    this.from = whenSunAt(this.top, near, lat, lon).getTime();
    this.to = whenSunAt(this.bottom, near, lat, lon).getTime();
  }

  /** The moment on the evening of the search when the Sun is about `alt` degrees up. It sinks almost evenly here. */
  date(alt: number): Date {
    return new Date(lerp(this.from, this.to, (this.top - alt) / (this.top - this.bottom)));
  }

  /** `photo`: share of the photographed sky at sea level, before height and night take it away. */
  set(date: Date, cam: { x: number; y: number; alt: number; pitch: number }): void {
    const w = this.world;
    // 200 km of travel tips the sky by almost two degrees, so the sky is worked out for where the camera is.
    const key = date.getTime() / 1000 + cam.x * 2.2;
    let morning = this.morning;
    if (!(Math.abs(key - this.last) < 1)) {
      this.last = key;
      const [lat, lon] = xyKmToLatlon(cam.x, cam.y, this.lat, this.lon);
      const h = heavens(date, lat, lon);
      w.setHeavens(h);
      this.sunAz = Math.atan2(h.sun.x, -h.sun.z);
      morning = this.morning = this.sunAz > 0;
      // In the same units as sunlight. A half Moon is far too little to see on the water by day or dusk.
      w.seaU.uMoonLight.value.setScalar(moonlight(h.moonLit) * Math.max(0, h.moon.y));
    }
    const s = w.sunAlt;
    // Which photograph, and how much of it. Night has no photograph: there the computed sky holds the real stars.
    const day = smooth(9, 17, s);
    const dusk = smooth(2.2, -2.2, s);
    const [a, b, mix]: [SkyName, SkyName, number] = s > 5 ? ['low', 'day', day] : ['low', 'dusk', dusk];
    const on = smooth(-9.5, -4.5, s) * (1 - smooth(Math.log(60), Math.log(1_500), Math.log(Math.max(cam.alt, 1))));
    const gain = SKY(s) / 2 ** LOW(s);
    // Clouds move on with the hours.
    w.photo.set(on, a, b, mix, gain, gain, this.sunAz, morning, (date.getTime() - this.to) / 3.6e6 * 0.004);

    // Looking straight down there is no bright air in the picture, and a camera opens up.
    const high = smooth(Math.log(4_000), Math.log(30_000), Math.log(Math.max(cam.alt, 1)));
    const down = smooth(-0.30, -0.95, cam.pitch) * smooth(120, 2500, cam.alt) * (1 - high);
    // Low over the water and looking down, there is only dark sea in the frame.
    const over = smooth(-0.08, -0.48, cam.pitch) * smooth(3, 70, cam.alt) * (1 - smooth(1_500, 14_000, cam.alt));
    w.exposure = 2 ** (lerp(LOW(s), HIGH(s) + 0.55, high) + down * 0.35 + over * 0.7);
    const blue = smooth(1.5, -4, s) * (1 - high);
    const u = w.grade.final.u;
    u.uBalance.value.set(lerp(1, 0.90, blue), lerp(1, 0.95, blue), lerp(1, 1.10, blue));
    AMBER.copy(LAMPLIGHT).divide(u.uBalance.value as THREE.Vector3);
    u.uSat.value = lerp(1.18, 1.02, Math.max(high, blue));
    // A light wind: few waves break. From a little higher more of them are in view.
    w.seaU.uFoam.value = lerp(0.22, 0.60, smooth(Math.log(4), Math.log(60), Math.log(Math.max(cam.alt, 1))));
    u.uVignette.value = lerp(0.42, 0.30, Math.max(blue, high));
    w.starGain((26 * smooth(-3, -10, s) * (1 - high) + 0.05 * high) / w.exposure, 0.2 / w.exposure);
  }

  private morning = false;
}

const LAMPLIGHT = new THREE.Vector3(1.0, 0.52, 0.13);
/** The missing boat's lamp. Corrected for the picture's colour balance, so it stays the same at every hour. */
export const AMBER = LAMPLIGHT.clone();
