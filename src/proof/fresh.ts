// The check that failed: 68 buoys that neither the tuning nor the 173 had used. It was run in the other repo, with the
// trip paid from the tank as everywhere here. A test compares these numbers with that repo's result file.
import { REPO } from '../sealed/data.ts';
export const FRESH = { buoys: 68, seen: 18, app: 16, file: 'research/new_days/results.json' } as const;
export const fresh = (): string => `<b>One check failed.</b> On ${FRESH.buoys} buoys never used before, the app found ${FRESH.app}, the last seen point ${FRESH.seen}. A small sample; the 2022 test below is much larger. <a href="${REPO}/blob/main/${FRESH.file}" rel="noopener">Result file</a>`;
