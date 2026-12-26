// The last polish: the names of the two lights, nothing to skip once the answer shows, no line through words in the search
// tool, a dot at each named point, and the stored day named as such. Each at the four sizes the page is checked at.
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { SIZES, open, searchTool, type Box, type P, type Win } from './at_rest.ts';

/** A constant of the plain version, which this side cannot import. */
const second = (name: string): number => +readFileSync('src/flat/film.ts', 'utf8').match(new RegExp(`${name} = ([\\d.]+)`))![1];
const hits = (a: Box, b: Box): boolean => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;

for (const key of ['', 'pacific', 'atlantic']) {
  test(`"It was here" in ${key || 'the first film'}: both lights have a name, nothing covers anything, nothing to skip`, async ({ page }) => {
    const errors = await open(page, key && `#/${key}`);
    const skip = page.locator('#skip');
    const until = (after: number) => page.evaluate((after) => {
      const w = window as unknown as Win;
      const { tale, reveal } = w.lastSeen;
      for (let i = 0; i < 6000 && !(tale.phase === 'above' && tale.t >= reveal.at.marker + after); i++) { if (tale.phase === 'opening') tale.search(); w.frame(1 / 30, false); }
      w.frame(0.001);
    }, after);
    await until(-0.4);
    await expect(skip).toBeVisible();
    await until(1.6);
    await expect(skip).toBeHidden();
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(700);
      await page.evaluate(() => { for (let i = 0; i < 3; i++) (window as unknown as Win).frame(0.001); });
      const s = await page.evaluate(() => {
        const { tale, world } = (window as unknown as Win).lastSeen;
        const box = (e: Element): Box => { const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom }; };
        const names = [...document.querySelectorAll<HTMLElement>('.label')].filter((e) => e.style.opacity === '1');
        const spot = (p: P): { x: number; y: number } => world.toScreen(...p)!;
        return { phase: tale.phase, names: names.map((e) => ({ text: e.textContent, box: box(e) })), lights: [spot(tale.found.buoy), spot(tale.found.boat)], words: ['say', 'tag'].map((id) => box(document.getElementById(id)!)) };
      });
      const where = `${width}x${height}`;
      expect(s.phase, where).toBe('above');
      expect(s.names.map((n) => n.text), where).toEqual(['The buoy', "The app's boat"]);
      s.names.forEach(({ box: b }, i) => {
        expect(b.l >= 0 && b.t >= 0 && b.r <= width && b.b <= height, `${where}: inside`).toBe(true);
        for (const w of [...s.words, s.names[1 - i].box]) expect(hits(b, w), `${where}: name ${i} over other words`).toBe(false);
        for (const q of s.lights) expect(hits(b, { l: q.x - 9, t: q.y - 9, r: q.x + 9, b: q.y + 9 }), `${where}: name ${i} over a light`).toBe(false);
        // It stands nearer to its own light than to the other one.
        const far = (q: { x: number; y: number }): number => Math.hypot(Math.max(b.l - q.x, q.x - b.r, 0), Math.max(b.t - q.y, q.y - b.b, 0));
        expect(far(s.lights[i]), where).toBeLessThan(far(s.lights[1 - i]));
        expect(far(s.lights[i]), where).toBeLessThan(60);
      });
    }
    expect(errors).toEqual([]);
  });
}

test('the recorded film shows the real position at the second the plain version counts on', async ({ page }) => {
  await open(page, '');
  const at = await page.evaluate((pressed) => {
    const w = window as unknown as Win;
    const { tale } = w.lastSeen;
    let n = 0;
    for (; n < 6000 && !(tale.phase === 'above' && tale.beat!.marker > 0); n++) { w.frame(1 / 30, false); if (tale.phase === 'opening' && tale.t > pressed) tale.search(); }
    return n / 30;
  }, second('PRESSED_S'));
  expect(Math.abs(at - second('HERE_S'))).toBeLessThan(0.15);
});

searchTool();
