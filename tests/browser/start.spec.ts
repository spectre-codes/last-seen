// The live version hands over to the plain one when it cannot go on, and the poster is there before anything else.
import { expect, test, type Page } from '@playwright/test';

const quiet = (page: Page) => page.routeWebSocket(/.*/, () => {});
const plain = (page: Page, why: string) => page.waitForFunction((why) => document.documentElement.dataset.plain === why && document.documentElement.dataset.ready === 'yes', why, { timeout: 25_000 });

test('the poster stands before three.js has arrived', async ({ page }) => {
  await quiet(page);
  let free = (): void => {};
  const held = new Promise<void>((r) => { free = r; });
  await page.route(/main\.ts|main-/, async (r) => { await held; await r.continue(); });
  await page.goto('?step', { waitUntil: 'commit' });
  await page.waitForFunction(() => { const e = document.querySelector<HTMLImageElement>('#poster'); return !!e && e.complete && e.naturalWidth > 600; });
  expect(await page.evaluate(() => performance.getEntriesByType('resource').some((r) => /three/.test(r.name)))).toBe(false);
  expect(await page.locator('#sea').evaluate((e) => getComputedStyle(e).opacity)).toBe('0');
  free();
  await page.waitForFunction(() => document.documentElement.dataset.ready === 'yes');
});

test('a lost graphics card leads to the plain version', async ({ page }) => {
  await quiet(page);
  await page.goto('?step&quality=low');
  await page.waitForFunction(() => document.documentElement.dataset.ready === 'yes');
  await page.evaluate(() => { document.querySelector<HTMLCanvasElement>('#sea')!.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext(); });
  await plain(page, 'lost');
  await expect(page.locator('#poster')).toBeVisible();
});

test('six seconds without anything arriving lead to the plain version', async ({ page }) => {
  await quiet(page);
  await page.route(/boat\.bin/, () => {}); // never answered
  await page.goto('?step&quality=low');
  await plain(page, 'late');
});

test('under 20 pictures a second for three seconds leads to the plain version', async ({ page }) => {
  await quiet(page);
  await page.addInitScript(() => { window.requestAnimationFrame = (f) => window.setTimeout(() => f(performance.now()), 80); });
  await page.goto('?quality=low');
  await plain(page, 'slow');
  await page.waitForFunction(() => document.querySelector('#say')!.textContent!.includes('Where would you look?'));
});

test('recording plays the film alone, without buttons, hints or a cursor', async ({ page }) => {
  await quiet(page);
  await page.goto('?record=1&step&quality=low');
  await page.waitForFunction(() => document.documentElement.dataset.ready === 'yes');
  const phase = await page.evaluate(() => { const w = window as unknown as { frame(dt: number, draw?: boolean): void; lastSeen: { tale: { phase: string } } }; for (let i = 0; i < 30 * 12; i++) w.frame(1 / 30, i % 30 === 0); return w.lastSeen.tale.phase; });
  expect(phase).not.toBe('opening');
  for (const id of ['#corner', '#acts', '#checked']) await expect(page.locator(id)).toBeHidden();
  expect(await page.locator('#sea').evaluate((e) => getComputedStyle(e).cursor)).toBe('none');
});
