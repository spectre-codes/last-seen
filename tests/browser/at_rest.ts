// The search tool at rest, checked at four page sizes in both versions: no line through words, a dot at each named point,
// and the stored practice day named as such. The live and the plain spec both run this.
import { expect, test, type Page } from '@playwright/test';

export type Box = { l: number; t: number; r: number; b: number };
export type P = [number, number];
export interface Win {
  frame(dt: number, draw?: boolean): void;
  lastSeen: {
    tale: { phase: string; t: number; beat: { marker: number } | null; found: { buoy: P; boat: P }; search(): void };
    world: { toScreen(x: number, y: number): { x: number; y: number } | null };
    reveal: { at: { ask: number; marker: number } };
    tool: { t: number; words: unknown[]; done: { plan: { start: P } }[]; world: { toScreen(x: number, y: number): { x: number; y: number } | null }; skip(): void };
  };
}
export const SIZES = [[1920, 1050], [1536, 730], [1366, 650], [390, 844]] as const;

export async function open(page: Page, query: string): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.routeWebSocket(/.*/, () => {});
  await page.goto(`?step&quality=low${query}`);
  await page.waitForFunction(() => document.documentElement.dataset.ready === 'yes');
  return errors;
}

export function searchTool(): void {
  for (const sample of ['karachi', 'galle', 'coxs']) {
    test(`search tool, ${sample}: no line runs through words, both named points have a dot, the day is named as stored`, async ({ page }) => {
      const errors = await open(page, `#/search?sample=${sample}`);
      for (const [width, height] of SIZES) {
        const where = `${width}x${height}`;
        await page.setViewportSize({ width, height });
        await page.evaluate(() => { const w = window as unknown as Win; w.frame(0.01); w.lastSeen.tool.skip(); for (let i = 0; i < 60; i++) w.frame(0.05, i > 56); });
        await page.waitForTimeout(700);
        await page.evaluate(() => { for (let i = 0; i < 40; i++) (window as unknown as Win).frame(0.05); });
        await expect(page.locator('#search .practice')).toContainText('Practice day: 25 December 2026, stored data.');
        const bits = await page.evaluate(() => {
          const { tool } = (window as unknown as Win).lastSeen;
          const box = (e: Element): Box => { const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom }; };
          const words = [...document.querySelectorAll<HTMLElement>('#tag, .label')].filter((e) => e.textContent && e.style.opacity !== '0').map((e) => ({ text: e.textContent!, ...box(e) }));
          return { words, dots: [[0, 0] as P, tool.done.at(-1)!.plan.start].map((p) => tool.world.toScreen(...p)!) };
        });
        expect(bits.words.map((w) => w.text), where).toEqual(expect.arrayContaining(['Last seen', 'Start here']));
        // The picture without its words: under each of them there is only sea and glow. A line is narrow and brighter than what lies on both sides of it.
        const png = (await page.screenshot({ style: '#stage, #labels, #call, #corner, .panel, #tag { visibility: hidden !important }' })).toString('base64');
        const step = await page.evaluate(async ([png, bits]) => {
          const im = new Image();
          im.src = `data:image/png;base64,${png}`;
          await im.decode();
          const c = document.createElement('canvas');
          [c.width, c.height] = [im.width, im.height];
          const d = c.getContext('2d', { willReadFrequently: true })!;
          d.drawImage(im, 0, 0);
          const { data, width } = d.getImageData(0, 0, im.width, im.height);
          const v = (x: number, y: number): number => { const i = 4 * (y * width + x); return (data[i] + data[i + 1] + data[i + 2]) / 3; };
          /** The most that any pixel of the box stands out on both sides, 6 px away, across or down. */
          const ridge = (b: Box): number => {
            let most = 0;
            const dot = (x: number, y: number): boolean => bits.dots.some((q) => Math.hypot(q.x - x, q.y - y) < 12);
            for (let y = Math.max(6, Math.round(b.t)); y < Math.min(im.height - 6, b.b); y++) for (let x = Math.max(6, Math.round(b.l)); x < Math.min(width - 6, b.r); x++) {
              if (dot(x, y)) continue;
              most = Math.max(most, v(x, y) - Math.max(v(x - 6, y), v(x + 6, y)), v(x, y) - Math.max(v(x, y - 6), v(x, y + 6)));
            }
            return most;
          };
          return { words: bits.words.map((w) => ({ text: w.text, over: ridge(w) })), dots: bits.dots.map((q) => v(Math.round(q.x), Math.round(q.y))) };
        }, [png, bits] as const);
        for (const w of step.words) expect.soft(w.over, `${where}: a line under "${w.text}"`).toBeLessThan(16);
        for (const v of step.dots) expect(v, `${where}: a dot`).toBeGreaterThan(120);
      }
      expect(errors).toEqual([]);
    });
  }
}
