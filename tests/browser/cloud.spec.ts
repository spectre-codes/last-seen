import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import type { BuoyCase } from '../../src/model/drift.ts';

const root = new URL('../../data/', import.meta.url);
const cases = (JSON.parse(readFileSync(new URL('real_buoy_dataset_2026.json', root), 'utf8')) as { test: BuoyCase[] }).test;
const ids = (JSON.parse(readFileSync(new URL('cloud_reference.json', root), 'utf8')) as { buoys: { id: string }[] }).buoys.map((b) => b.id);

test('GPU cloud matches the CPU cloud within 3%: 50,000 particles, 10 buoys', async ({ page }) => {
  // After a source change the dev server tells the next page it sees to reload. Not in the middle of a test.
  await page.routeWebSocket(/.*/, () => {});
  await page.goto('tests/browser/blank.html');
  const rows = await page.evaluate(async (list) => {
    const at = (p: string): string => `/last-seen/src/${p}`;
    const { WebGLRenderer } = await import(/* @vite-ignore */ at('gpu/three.ts'));
    const sim = await import(/* @vite-ignore */ at('gpu/cloudSim.ts'));
    const cpu = await import(/* @vite-ignore */ at('model/cloud.ts'));
    const drift = await import(/* @vite-ignore */ at('model/drift.ts'));
    const renderer = new WebGLRenderer();
    return list.map((c: BuoyCase) => {
      const p = drift.prepareCase(c);
      const g = sim.simulateCloud(renderer, p, 250, 200, 3);
      const all = cpu.simulateCloudCpu(p, 50_000, 11);
      // Halfway and at the end, so the replay is checked too and not only the last frame.
      const d = [12, 24].map((k) => cpu.cloudDifference(
        cpu.cloudStats(sim.readCloudLayer(renderer, g, k)), cpu.cloudStats(all, 50_000, k * 100_000)));
      g.dispose();
      return { id: c.platform_code, onGpu: g.onGpu, d };
    });
  }, ids.map((id) => cases.find((c) => c.platform_code === id)!));
  expect(rows).toHaveLength(10);
  for (const r of rows) {
    console.log(r.id, r.d.map((d: { mean: number; spread: number }) => `mean ${(100 * d.mean).toFixed(2)}% spread ${(100 * d.spread).toFixed(2)}%`).join(' | '));
    expect(r.onGpu).toBe(true);
    for (const d of r.d) {
      expect(d.mean).toBeLessThan(0.03);
      expect(d.spread).toBeLessThan(0.03);
    }
  }
});
