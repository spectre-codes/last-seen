// The real sky for a place and time: Sun, Moon, Venus and the stars. Scene axes: x east, y up, z south.
import * as A from 'astronomy-engine';
import * as THREE from 'three';

export interface Heavens {
  sun: THREE.Vector3;
  moon: THREE.Vector3;
  venus: THREE.Vector3;
  moonLit: number;
  venusMag: number;
  /** Turns J2000 star directions into scene directions. */
  stars: THREE.Matrix3;
}

function direction(body: A.Body, t: A.AstroTime, obs: A.Observer): THREE.Vector3 {
  const e = A.Equator(body, t, obs, true, true);
  const h = A.Horizon(t, obs, e.ra, e.dec);
  const alt = (h.altitude * Math.PI) / 180;
  const az = (h.azimuth * Math.PI) / 180;
  return new THREE.Vector3(Math.cos(alt) * Math.sin(az), Math.sin(alt), -Math.cos(alt) * Math.cos(az));
}

export function heavens(date: Date, lat: number, lon: number): Heavens {
  const t = A.MakeTime(date);
  const obs = new A.Observer(lat, lon, 0);
  const r = A.Rotation_EQJ_HOR(t, obs).rot; // columns: north, west, zenith
  const row = (k: number): [number, number, number] => [r[0][k], r[1][k], r[2][k]];
  const [n, w, z] = [row(0), row(1), row(2)];
  return {
    sun: direction(A.Body.Sun, t, obs),
    moon: direction(A.Body.Moon, t, obs),
    venus: direction(A.Body.Venus, t, obs),
    moonLit: A.Illumination(A.Body.Moon, t).phase_fraction,
    venusMag: A.Illumination(A.Body.Venus, t).mag,
    stars: new THREE.Matrix3().set(-w[0], -w[1], -w[2], z[0], z[1], z[2], -n[0], -n[1], -n[2]),
  };
}

/**
 * Light from the Moon as a share of sunlight, from how much of its disc is lit (0..1).
 * A crescent is far dimmer than its area suggests: 14% lit gives about 1% of a full Moon, which is itself
 * 1/400,000 of the Sun. Brightness law: Allen, Astrophysical Quantities, from the angle Sun-Moon-Earth.
 */
export function moonlight(lit: number): number {
  const angle = (Math.acos(Math.min(1, Math.max(-1, 2 * lit - 1))) * 180) / Math.PI;
  return 10 ** (-0.4 * (0.026 * angle + 4e-9 * angle ** 4)) / 400_000;
}

/** The moment on that evening when the Sun stands at `alt` degrees on its way down. */
export function whenSunAt(alt: number, near: Date, lat: number, lon: number): Date {
  const obs = new A.Observer(lat, lon, 0);
  const from = new Date(near.getTime() - 6 * 3_600_000);
  const t = A.SearchAltitude(A.Body.Sun, obs, -1, from, 1, alt);
  if (!t) throw new Error(`The Sun never reaches ${alt} degrees here`);
  return t.date;
}
