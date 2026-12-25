// The result of one story in words. Every number comes from answer.ts.
import type { Answer, Verdict } from './answer.ts';

/** A number and its unit never part at the end of a line. */
const km = (n: number): string => `<i>${n.toFixed(1)} km</i>`;
const date = (iso: string, o: Intl.DateTimeFormatOptions): string => new Date(iso).toLocaleString('en-GB', { timeZone: 'UTC', ...o });
const DAY = { day: 'numeric', month: 'long', year: 'numeric' } as const;

export interface VerdictMeta { id: string; start: string; end: string; shiftH: number }

function span({ start, end }: VerdictMeta): string {
  const same = date(start, { month: 'long', year: 'numeric' }) === date(end, { month: 'long', year: 'numeric' });
  return `${date(start, same ? { day: 'numeric' } : DAY)} to ${date(end, DAY)}`;
}

/** How far it drifted, how far off the app was, who found it, and where that comes from. `mine`: the visitor's own search. */
export function verdict(a: Answer, m: VerdictMeta, mine: Verdict | null = null, played = true): string {
  const app = `The app was ${km(a.missKm)} off and ${a.app.found ? 'found' : 'missed'} it.`;
  // Said against what the app did: "does not" after a find, "misses it too" after a miss, and a win of the other plainly.
  const last = a.aroundLastSeen.found;
  const other = mine
    ? mine.found ? 'You found it.' : a.app.found ? 'You did not.' : 'You missed it too.'
    : a.app.found ? last ? 'A search where it was last seen finds it too.' : 'A search where it was last seen does not.'
    : last ? 'A search where it was last seen finds it.' : 'A search where it was last seen misses it too.';
  return `<span class="verdict"></span>It drifted <b>${a.driftKm.toFixed(1)} km</b>. ${app} ${other}<small>NOAA buoy ${m.id}, ${span(m)}${played && m.shiftH > 2 ? `, played ${m.shiftH} hours later so that it ends at sunrise` : ''}</small>`;
}
