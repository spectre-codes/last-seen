import type { BuoyCase } from './model/drift.ts';
import { evaluateBuoy } from './model/evaluate.ts';
import datasetUrl from '../data/real_buoy_dataset_2026.json?url';

const app = document.querySelector<HTMLElement>('#app')!;
const { test } = (await (await fetch(datasetUrl)).json()) as { test: BuoyCase[] };
const t0 = performance.now();
const r = test.map((c) => evaluateBuoy(c));
const ms = performance.now() - t0;
app.textContent = `Last Seen, model check. ${r.length} buoys rerun in this browser in ${ms.toFixed(0)} ms. `
  + `Found with 120 km of fuel: ${r.filter((x) => x.foundA).length} searching around the last seen point, `
  + `${r.filter((x) => x.foundB).length} searching where the model says they drifted, travel included.`;
