// Daylight: a search in the dark finds little.
import { Body, Equator, Horizon, Observer, SearchRiseSet } from 'astronomy-engine';

function altitude(o: Observer, ms: number): number {
  const d = new Date(ms);
  const e = Equator(Body.Sun, d, o, true, true);
  return Horizon(d, o, e.ra, e.dec, 'normal').altitude;
}
/** The first moment between two times at which it is dark (Sun 6° down, the end of civil twilight), or null. */
export function darkFrom(lat: number, lon: number, from: number, to: number): number | null {
  const o = new Observer(lat, lon, 0);
  for (let t = from; t <= to; t += 300_000) if (altitude(o, t) < -6) return t;
  return null;
}
/** The next sunset within a day, or null. */
export const sunset = (lat: number, lon: number, from: number): number | null => SearchRiseSet(Body.Sun, new Observer(lat, lon, 0), -1, new Date(from), 1)?.date.getTime() ?? null;
