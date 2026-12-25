import { SIGHT_KM, type Pt } from '../model/track.ts';
/** What counts as seen: a circle of 2 km. */
export const ring = ([x, y]: Pt, r = SIGHT_KM): Pt[] => Array.from({ length: 49 }, (_, i): Pt => [x + r * Math.sin((i / 24) * Math.PI), y + r * Math.cos((i / 24) * Math.PI)]);
