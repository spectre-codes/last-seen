import { describe, expect, it } from 'vitest';
import story from '../../src/data/story-5501724.json';
import { heavens, moonlight, whenSunAt } from '../../src/story/ephemeris.ts';

describe('moonlight follows the phase', () => {
  it('full Moon is 1/400,000 of the Sun, half is about a tenth of full, new is almost nothing', () => {
    expect(moonlight(1) * 400_000).toBeCloseTo(1, 6);
    expect(moonlight(0.5) / moonlight(1)).toBeGreaterThan(0.07);
    expect(moonlight(0.5) / moonlight(1)).toBeLessThan(0.12);
    expect(moonlight(0) / moonlight(1)).toBeLessThan(0.0005);
  });

  it('on this evening the Moon is a thin crescent and lights the sea by less than a millionth of the Sun', () => {
    const { lat0, lon0 } = story.case;
    const h = heavens(whenSunAt(-2.4, new Date('2026-08-16T03:00:00Z'), lat0, lon0), lat0, lon0);
    expect(h.moonLit).toBeGreaterThan(0.1);
    expect(h.moonLit).toBeLessThan(0.18);
    expect(moonlight(h.moonLit)).toBeLessThan(1e-7);
  });
});
