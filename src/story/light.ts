// The light. The Sun, Moon, Venus and stars are where they really were at that place and moment; the story only
// chooses the moment. At sea level a photographed sky stands in front of the computed one, turned to the real Sun.
import { xyKmToLatlon } from '../model/geo.ts';
import type { SkyName } from '../render/photo.ts';
import type { World } from '../render/world.ts';
import { curve, lerp, smooth } from './curves.ts';
import { heavens, moonlight, whenSunAt } from './ephemeris.ts';

// How a camera on the water would expose each height of the Sun, as log2.
const EXPOSE = curve([[-26, 10.35], [-14, 10.35], [-10, 10.4], [-8, 10.25], [-6, 9.6], [-3.3, 8.2], [-1.5, 6.4], [0, 5.0], [4, 3.5], [9, 2.85], [30, 1.75], [70, 1.35]]);
/** How bright the photographed sky stands in the picture: mean sky times exposure. */
const SKY = curve([[-10, 0.10], [-6, 0.17], [-2, 0.26], [3, 0.34], [12, 0.42], [40, 0.50]]);

/** Hours between the buoy's day and the hour at which we play it, so that the story ends at sunrise. */
export const SHIFT_H = 1;

export class Daylight {
  private readonly from: number;
  private readonly to: number;
  private readonly top = 24;
  private readonly bottom = -16;
  private last = NaN;
  /** The Sun's bearing, radians. */
  sunAz = 0;

  /** `end`: when the buoy's 24 hours were over. The morning after it is the morning of both searches. */
  constructor(private readonly world: World, private readonly end: Date, private readonly lat: number, private readonly lon: number) {
    const near = new Date(end.getTime() - 3 * 3.6e6);
    this.from = whenSunAt(this.bottom, near, lat, lon, 1).getTime();
    this.to = whenSunAt(this.top, near, lat, lon, 1).getTime();
  }

  /** The moment on that morning when the Sun is about `alt` degrees up. It climbs almost evenly here. */
  morning(alt: number): Date {
    return new Date(lerp(this.from, this.to, (alt - this.bottom) / (this.top - this.bottom)));
  }

  /** The missing boat's own day: `hours` after it was last seen, played SHIFT_H later than the data. */
  adrift(hours: number, of: number): Date {
    return new Date(this.end.getTime() + (SHIFT_H + hours - of) * 3.6e6);
  }

  set(date: Date, cam: { x: number; y: number; alt: number; pitch: number }): void {
    const w = this.world;
    // 200 km of travel tips the sky by almost two degrees, so the sky is worked out for where the camera is.
    const key = date.getTime() / 1000 + cam.x * 2.2;
    if (!(Math.abs(key - this.last) < 1)) {
      this.last = key;
      const [lat, lon] = xyKmToLatlon(cam.x, cam.y, this.lat, this.lon);
      const h = heavens(date, lat, lon);
      w.setHeavens(h);
      this.sunAz = Math.atan2(h.sun.x, -h.sun.z);
      // In the same units as sunlight. A thin Moon is far too little to see on the water by day or dusk.
      w.seaU.uMoonLight.value.setScalar(moonlight(h.moonLit) * Math.max(0, h.moon.y));
    }
    const s = w.sunAlt;
    // Which photograph, and how much of it. Night has no photograph: there the computed sky holds the real stars.
    const day = smooth(9, 17, s);
    const dusk = smooth(2.2, -2.2, s);
    const [a, b, mix]: [SkyName, SkyName, number] = s > 5 ? ['low', 'day', day] : ['low', 'dusk', dusk];
    const on = smooth(-9.5, -4.5, s) * (1 - smooth(Math.log(200), Math.log(4_000), Math.log(Math.max(cam.alt, 1))));
    const gain = SKY(s) / 2 ** EXPOSE(s);
    // Clouds move on with the hours.
    w.photo.set(on, a, b, mix, gain, gain, this.sunAz, false, ((date.getTime() - this.to) / 3.6e6) * 0.004);

    // Low over the water and looking down, there is only dark sea in the frame, and a camera opens up.
    const over = smooth(-0.08, -0.48, cam.pitch) * smooth(3, 70, cam.alt);
    w.exposure = 2 ** (EXPOSE(s) + over * 0.7);
    const blue = smooth(1.5, -4, s);
    const u = w.grade.final.u;
    // By night the eye sees little colour: a grey sea with some green in it, so that the lamp is the only colour.
    const night = smooth(-7, -12, s);
    u.uBalance.value.set(lerp(lerp(1, 0.90, blue), 1.10, night), lerp(lerp(1, 0.95, blue), 1.04, night), lerp(lerp(1, 1.10, blue), 0.80, night));
    u.uSat.value = lerp(lerp(1.18, 1.02, blue), 0.92, night);
    // A light wind: few waves break. From a little higher more of them are in view.
    w.seaU.uFoam.value = lerp(0.22, 0.60, smooth(Math.log(4), Math.log(60), Math.log(Math.max(cam.alt, 1))));
    u.uVignette.value = lerp(0.42, 0.30, blue);
    w.starGain((70 * smooth(-3, -10, s)) / w.exposure, 0.2 / w.exposure);
    w.above.sunAt(this.sunAz);
  }
}
