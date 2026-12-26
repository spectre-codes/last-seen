// The check that failed is told with the numbers of its result file, on the page and in the README.
import { existsSync, readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';

vi.stubGlobal('__SEALED_LOCAL__', false);
const { FRESH, fresh } = await import('../../src/proof/fresh.ts');
const readme = readFileSync(new URL('../../README.md', import.meta.url), 'utf8');
const lists = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { dependencies: Record<string, string> };

it('said as a loss, on the proof page and in the README', () => {
  expect(FRESH.app).toBeLessThan(FRESH.seen);
  const line = fresh().replace(/<[^>]+>/g, '');
  expect(line).toContain(`One check failed. On ${FRESH.buoys} buoys never used before, the app found ${FRESH.app}, the last seen point ${FRESH.seen}.`);
  const loses = readme.slice(readme.indexOf('### Where it loses'), readme.indexOf('### Tried, not in the app'));
  expect(loses).toContain(`**The app found ${FRESH.app} and the last seen point ${FRESH.seen}.**`);
  expect(loses).toContain(`https://github.com/spectre-codes/last-seen-sealed/blob/main/${FRESH.file}`);
  // The count that mixes in buoys used before is never given as a result.
  expect(readme + line).not.toMatch(/\b111\b/);
});
const file = new URL(`../../../last-seen-sealed/${FRESH.file}`, import.meta.url);
it.skipIf(!existsSync(file))('the numbers are those of the result file next door', () => {
  const r = (JSON.parse(readFileSync(file, 'utf8')) as { strictly_new_buoys: { n: number; n_days: number; baseline: { found_a: number; found_b_transit: number; day_ci95_transit_pct_pts: [number, number]; verdict: string } } }).strictly_new_buoys;
  expect([r.n, r.baseline.found_a, r.baseline.found_b_transit, r.baseline.verdict]).toEqual([FRESH.buoys, FRESH.seen, FRESH.app, 'FAIL']);
  const [from, to] = r.baseline.day_ci95_transit_pct_pts;
  expect(readme).toContain(`on ${r.n_days} days of 2026`);
  expect(readme).toContain(`from ${Math.round(-from)} points worse to ${Math.round(to)} points better`);
});
it('the licence file that goes out with the page names every package and is up to date', async () => {
  const { PACKAGES, licenses } = await import('../../scripts/licenses.ts');
  expect(PACKAGES).toEqual(expect.arrayContaining(Object.keys(lists.dependencies)));
  expect(readFileSync(new URL('../../public/THIRD_PARTY_LICENSES.txt', import.meta.url), 'utf8')).toBe(licenses());
});
