// A compass points to magnetic north. The difference comes from NOAA's World Magnetic Model.
import geomagnetism from 'geomagnetism';

/** Degrees that magnetic north lies east of true north. */
export const declination = (lat: number, lon: number, when: number): number => geomagnetism.model(new Date(when), { allowOutOfBoundsModel: true }).point([lat, lon]).decl;
export const magnetic = (trueDeg: number, decl: number): number => (Math.round(trueDeg - decl) + 720) % 360;
export const deg = (v: number): string => `${String((Math.round(v) + 360) % 360).padStart(3, '0')}°`;
