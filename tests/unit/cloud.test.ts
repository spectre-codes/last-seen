import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { prepareCase, type BuoyCase } from '../../src/model/drift.ts';
import { cloudDifference, cloudStats, simulateCloudCpu, type CloudStats } from '../../src/model/cloud.ts';

const root = new URL('../../data/', import.meta.url);
const cases = (JSON.parse(readFileSync(new URL('real_buoy_dataset_2026.json', root), 'utf8')) as { test: BuoyCase[] }).test;
const ref = JSON.parse(readFileSync(new URL('cloud_reference.json', root), 'utf8')) as { n: number; buoys: ({ id: string } & CloudStats)[] };

describe('CPU cloud against the original numpy cloud, 50,000 particles', () => {
  it.each(ref.buoys)('buoy $id: mean and spread within 3%', (r) => {
    const all = simulateCloudCpu(prepareCase(cases.find((c) => c.platform_code === r.id)!), ref.n, 7);
    const d = cloudDifference(cloudStats(all, ref.n, 24 * ref.n * 2), r);
    expect(d.mean).toBeLessThan(0.03);
    expect(d.spread).toBeLessThan(0.03);
  });
});
