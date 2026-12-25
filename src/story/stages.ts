// The stories that can be played. Each is one of the 173 buoys, chosen to tell a story, and nothing in the answer changes
// with it. What differs is where the camera stands, because the Sun comes up in another place in each sea.
import indian from '../data/story-7810887.json';
import pacific from '../data/story-5501724.json';
import atlantic from '../data/story-7810646.json';
import sats from '../data/clouds.json';
import { curve } from './curves.ts';

type Lerp = readonly [from: number, to: number];
export interface Stage {
  /** Its address, `#/pacific`. The first one has none. */
  key: string;
  /** What it is called on the button that leads to it. */
  title: string;
  data: typeof indian;
  sky: keyof typeof sats;
  /** Hours between the buoy's day and the hour at which we play it, so that the story ends at sunrise. */
  shiftH: number;
  /** Bearings, degrees. The first look over the water, the way your boat points, the view over your own search, the
   *  first view over the drift and how far it turns towards the day, and the view of the buoy at sunrise. */
  open: number; bow: number; look: number; drift: number; turn: number; beside: number;
  /** The missing boat's day, from its sunrise to its sunset side, and how far the boat points to the left of that. */
  day: Lerp; boat: Lerp;
  /** Hours adrift against seconds in its shot: sunrise, noon, sunset, then five seconds and more of night. */
  hours: (t: number) => number;
  /** Said while the drift is seen from above, where the clouds covered it. */
  under?: string;
}

const EVEN = curve([[0, 1.0], [2.5, 1.5], [4.3, 6.1], [5.9, 8.4], [7.3, 12.7], [8.4, 13.4], [9.3, 14.7], [13.1, 24], [15, 24]]);

export const STAGES: readonly Stage[] = [
  { key: '', title: 'The Indian Ocean story', data: indian, sky: 'indian', shiftH: 1, open: 122.5, bow: 149, look: 58, drift: 8, turn: 44, beside: 95, day: [138, 222], boat: [56, 100], hours: EVEN },
  // North of the Sun's path in August: the day goes round by the north.
  { key: 'pacific', title: 'The Pacific story', data: pacific as unknown as typeof indian, sky: 'pacific', shiftH: 15, open: 85.5, bow: 112, look: 21, drift: 1, turn: 36, beside: 58, day: [52, -32], boat: [140, 96], hours: EVEN, under: 'That day, this sea was under cloud.' },
  // Midsummer at 40 degrees north: a long day, a wide way round for the Sun, a short night.
  { key: 'atlantic', title: 'A day the app failed', data: atlantic as unknown as typeof indian, sky: 'atlantic', shiftH: 8, open: 70.5, bow: 97, look: 6, drift: 36, turn: 0, beside: 43, day: [86, 262], boat: [56, 140], hours: curve([[0, 1.1], [2.5, 1.8], [4.3, 7.3], [5.9, 10.2], [7.3, 15.0], [8.4, 15.9], [9.3, 17.4], [13.1, 24], [15, 24]]) },
];

const keyOf = (hash: string): string => hash.match(/^#\/(\w+)/)?.[1] ?? '';
/** The story an address asks for, or null when it asks for another part of the app. */
export const stageAt = (hash: string): Stage | null => STAGES.find((s) => s.key === keyOf(hash)) ?? null;
/** The story of one buoy, if it has one. */
export const stageOf = (buoy: string): Stage | null => STAGES.find((s) => s.data.case.platform_code === buoy) ?? null;
