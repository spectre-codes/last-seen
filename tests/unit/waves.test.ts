// The waves are the forecast's: their height adds up, and every one of them runs at the speed deep water gives it.
import { expect, test } from 'vitest';
import story from '../../src/data/story-5501724.json';
import { buildSpectrum, waveTrains } from '../../src/render/ocean.ts';

const sea = story.sea as Parameters<typeof buildSpectrum>[0];

test('splitting the sea into trains keeps the forecast height', () => {
  const total = Math.sqrt(waveTrains(sea).reduce((e, t) => e + t.hs ** 2, 0));
  expect(total).toBeCloseTo(sea.wave_height, 2);
});

test('waves run at their true deep water speed', () => {
  const { big } = buildSpectrum(sea);
  expect(big.length).toBeGreaterThan(100);
  for (const w of big) {
    const length = (2 * Math.PI) / Math.hypot(w.kx, w.kz);
    const speed = w.w / Math.hypot(w.kx, w.kz);
    expect(speed).toBeCloseTo(Math.sqrt((9.81 * length) / (2 * Math.PI)), 1);
  }
});
