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
    // Leaving for another part in the middle of this takes the names along.
    await page.evaluate(() => { location.hash = '#/proof'; });
    await page.waitForTimeout(700); // through a moment of black
    await page.evaluate(() => (window as unknown as Win).frame(0.02));
    expect(await page.locator('.label.light').evaluateAll((l) => l.map((e) => (e as HTMLElement).style.opacity))).toEqual(['0', '0']);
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

for (const key of ['', 'pacific', 'atlantic']) {
  test(`"Where would you look now?" on a phone in ${key || 'the first film'}: single lights, and their number stays true`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const errors = await open(page, key && `#/${key}`);
    const until = (after: number) => page.evaluate((after) => {
      const w = window as unknown as Win;
      const { tale, reveal } = w.lastSeen;
      for (let i = 0; i < 6000 && !(tale.phase === 'above' && tale.t >= reveal.at.ask + after); i++) { if (tale.phase === 'opening') tale.search(); w.frame(1 / 30, false); }
      for (let i = 0; i < 3; i++) w.frame(0.001);
    }, after);
    const counted = () => page.evaluate(() => { const { tale, world } = (window as unknown as { lastSeen: { tale: { p: { specks: { count(r: unknown, c: unknown): Promise<number> } } }; world: { renderer: unknown; camera: unknown } } }).lastSeen; return tale.p.specks.count(world.renderer, world.camera); });
    await until(0.9);
    await page.waitForTimeout(400);
    await page.evaluate(() => (window as unknown as Win).frame(0.001));
    const said = +(await page.locator('#tag').innerText()).match(/About ([\d,]+) in view/)![1].replace(',', '');
    expect(Math.abs((await counted()) - said)).toBeLessThan(1000);
    // Lights that stand apart: next to most bright pixels there is a much darker one. In a white patch there is none.
    const png = (await page.screenshot({ style: '#stage, #labels, #corner { visibility: hidden !important }' })).toString('base64');
    const apart = await page.evaluate(async (png) => {
      const im = new Image();
      im.src = `data:image/png;base64,${png}`;
      await im.decode();
      const c = document.createElement('canvas');
      [c.width, c.height] = [im.width, im.height];
      const d = c.getContext('2d')!;
      d.drawImage(im, 0, 0);
      const { data, width, height } = d.getImageData(0, 0, im.width, im.height);
      const v = (x: number, y: number): number => data[4 * (y * width + x) + 1];
      let [bright, free] = [0, 0];
      for (let y = 3; y < height - 3; y++) for (let x = 3; x < width - 3; x++) {
        if (v(x, y) < 150) continue;
        bright++;
        let least = 255;
        for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) least = Math.min(least, v(x + i, y + j));
        if (least < 0.6 * v(x, y)) free++;
      }
      return { bright, share: free / bright };
    }, png);
    console.log(`${key || 'first'}: ${apart.bright} bright pixels, ${(100 * apart.share).toFixed(0)}% with dark water beside them`);
    expect(apart.bright).toBeGreaterThan(500);
    // The white patch of the version before had 2 to 6 of 100.
    expect(apart.share).toBeGreaterThan(0.5);
    // To the last moment at which the number is on the page.
    await until(2.6);
    await expect(page.locator('#tag')).toContainText('in view, one small light each');
    expect(Math.abs((await counted()) / said - 1)).toBeLessThan(0.04);
    expect(errors).toEqual([]);
  });
}

for (const key of ['', 'pacific', 'atlantic']) {
  test(`the result of ${key || 'the first film'} does not touch the buoy`, async ({ page }) => {
    await open(page, key && `#/${key}`);
    await page.evaluate(() => { const w = window as unknown as Win; const { tale } = w.lastSeen; for (let i = 0; i < 6000 && !(tale.phase === 'end' && tale.t >= 7); i++) { if (tale.phase === 'opening') tale.search(); w.frame(1 / 30, false); } });
    for (const [width, height] of [[1920, 1080], ...SIZES]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => { for (let i = 0; i < 4; i++) (window as unknown as Win).frame(0.02); });
      await page.waitForTimeout(600);
      // The buoy is a ball that rides the waves (BUOY_R in src/render): its middle and its sides, as the camera sees them over the next 12 seconds.
      const near = await page.evaluate(() => {
        const w = window as unknown as Win & { lastSeen: { tale: { time: number }; world: { ocean: { heightAt(x: number, z: number, t: number): number }; camera: { fov: number; position: { x: number; y: number; z: number } }; place(x: number, y: number, h: number): { clone(): { x: number; y: number; z: number; project(c: unknown): { x: number; y: number } } } } } };
        const { world, tale } = w.lastSeen;
        const lines: DOMRect[] = [];
        const texts = document.createTreeWalker(document.getElementById('say')!, NodeFilter.SHOW_TEXT);
        while (texts.nextNode()) { const range = document.createRange(); range.selectNodeContents(texts.currentNode); lines.push(...range.getClientRects()); }
        let least = Infinity;
        for (let i = 0; i < 12; i++) {
          for (let k = 0; k < 15; k++) w.frame(1 / 15, k === 14);
          const at = world.place(...tale.found.buoy, world.ocean.heightAt(tale.found.buoy[0] * 1000, -tale.found.buoy[1] * 1000, tale.time)).clone();
          const c = world.camera.position;
          const far = Math.hypot(at.x - c.x, at.y - c.y, at.z - c.z);
          const r = ((0.175 / far) * innerHeight) / (2 * Math.tan((world.camera.fov * Math.PI) / 360));
          const q = at.project(world.camera);
          const [x, y] = [(q.x * 0.5 + 0.5) * innerWidth, (0.5 - q.y * 0.5) * innerHeight];
          for (const l of lines) least = Math.min(least, Math.hypot(Math.max(l.left - x, x - l.right, 0), Math.max(l.top - y, y - l.bottom, 0)) - r);
        }
        return { least };
      });
      console.log(`${key || 'first'} ${width}x${height}: ${near.least.toFixed(0)} px between the words and the buoy`);
      expect(near.least, `${width}x${height}`).toBeGreaterThan(0);
    }
  });
}
