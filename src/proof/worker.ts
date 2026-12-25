// Runs the 173 again off the main thread, so that the picture does not stop for it.
import type { BuoyCase } from '../model/drift.ts';
import { rerun } from './rerun.ts';

fetch(`${import.meta.env.BASE_URL}cases.json`)
  .then((r) => r.json() as Promise<BuoyCase[]>)
  .then((cases) => postMessage(rerun(cases)), () => postMessage(null));
