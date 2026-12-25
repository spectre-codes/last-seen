// The big test: 23,338 drifts of 2022. The numbers are read from the result file as it was handed over, never typed.
// Nothing on the screen uses it yet: what it calls "app" blends the five current points in another way than the app does.
import results from '../../data/big-test/RESULTS.json';

const all = results['surface / EVERYTHING (locked model only)'];
export const BIG = { drifts: all.cases, buoys: all.buoys, seen: all.found_a, app: all.found_b } as const;
export const pct = (v: number): string => `${v.toFixed(1)}%`;
export const count = (n: number): string => n.toLocaleString('en-US');
/** The line meant for the opening screen. Not shown: see scripts/big_test_compare.ts. */
export const bigLine = (): string => `Checked on ${count(BIG.drifts)} real drifts from 2022. Found ${pct(BIG.app)}. Searching where it was last seen: ${pct(BIG.seen)}.`;
