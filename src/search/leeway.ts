// How the wind pushes what is missing. Rates: Allen's field data as given by Breivik and Allen (2008), J. Marine Systems 69.
// Slopes are % of the 10 m wind, spreads in cm/s. The offsets are zero for these five.
export interface Leeway { key: string; name: string; urdu: string; down: number; cross: number; downStd: number; crossStd: number }

export const LEEWAY: readonly Leeway[] = [
  { key: 'skiff', name: 'Small open boat with outboard', urdu: 'چھوٹی کھلی کشتی، آؤٹ بورڈ انجن کے ساتھ', down: 3.15, cross: 1.29, downStd: 2.2, crossStd: 2.2 },
  { key: 'swamped', name: 'Small boat, swamped or capsized', urdu: 'چھوٹی کشتی، پانی سے بھری یا الٹی ہوئی', down: 1.65, cross: 0.39, downStd: 3.1, crossStd: 2.9 },
  { key: 'fishing', name: 'Fishing vessel', urdu: 'ماہی گیری کی بڑی کشتی', down: 2.47, cross: 2.76, downStd: 12.0, crossStd: 9.4 },
  { key: 'person', name: 'Person in the water', urdu: 'پانی میں انسان', down: 0.96, cross: 0.54, downStd: 12.0, crossStd: 9.4 },
  { key: 'buoy', name: 'Drifting buoy (what we tested)', urdu: 'بہتا ہوا بوائے (جس پر جانچ ہوئی)', down: 0, cross: 0, downStd: 0, crossStd: 0 },
];
export const leeway = (key: string): Leeway => LEEWAY.find((l) => l.key === key) ?? LEEWAY[0];
/** 1.15 was tuned on buoys, so only a buoy gets it. */
export const alphaFor = (l: Leeway): number => (l.key === 'buoy' ? 1.15 : 1);
/** cm/s to km/h */
export const CMS = 0.036;
