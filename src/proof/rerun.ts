// All 173 buoys once more, from the ocean currents to the two counts: the same function that the tests check.
import { evaluateBuoy } from '../model/evaluate.ts';
import type { BuoyCase } from '../model/drift.ts';

export interface Rerun { n: number; seen: number; app: number; ms: number }

/** `ms` is the time for the drifts and searches alone, without loading the data. */
export function rerun(cases: readonly BuoyCase[], now: () => number = () => performance.now()): Rerun {
  const from = now();
  const r = cases.map((c) => evaluateBuoy(c));
  const ms = now() - from;
  return { n: r.length, seen: r.filter((b) => b.foundA).length, app: r.filter((b) => b.foundB).length, ms };
}
