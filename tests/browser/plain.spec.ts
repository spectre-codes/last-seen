// The page where 3D cannot work: Chrome started with --disable-3d-apis, and a live version that gives up.
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const big = JSON.parse(readFileSync('data/big-test-2022/result.json', 'utf8')) as { cases: number; app: { percent: number }; last_seen: { percent: number } };
const LINE = `Checked on ${big.cases.toLocaleString('en-US')} real drifts from 2022. Found ${big.app.percent.toFixed(1)}%. Searching where it was last seen: ${big.last_seen.percent.toFixed(1)}%.`;

interface Eye { toScreen(x: number, y: number): { x: number; y: number } | null }
interface Win { frame(dt: number, draw?: boolean): void; lastSeen: { why: string; proof: { t: number; picked: number | null; world: Eye }; tool: { done: { plan: { legs: unknown[] } }[]; skip(): void } } }

test.use({ launchOptions: { args: ['--disable-3d-apis', '--ozone-platform=headless'] } });

async function open(page: Page, hash = ''): Promise<{ problems: string[]; asked: string[] }> {
  const [problems, asked]: [string[], string[]] = [[], []];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('request', (r) => asked.push(r.url()));
  await page.routeWebSocket(/.*/, () => {});
  await page.goto(`?step${hash}`);
  await page.waitForFunction(() => document.documentElement.dataset.ready === 'yes');
  return { problems, asked };
}
const run = (page: Page, s: number) => page.evaluate((s) => { const w = window as unknown as Win; for (let t = 0; t < s; t += 1 / 30) w.frame(1 / 30, false); for (let i = 0; i < 4; i++) w.frame(0.01); }, s);

test('without 3D: the question, the number, an answer, and never three.js', async ({ page }) => {
  expect(await page.evaluate(() => document.createElement('canvas').getContext('webgl2'))).toBeNull();
  const { problems, asked } = await open(page);
  await run(page, 0.5);
  await expect(page.locator('#say')).toHaveText('A boat is missing. You have one tank of diesel. Where would you look?');
  await expect(page.locator('#checked a')).toHaveText(LINE);
  await expect(page.locator('#checked a')).toHaveAttribute('href', '#/proof');
  await expect(page.locator('#checked a')).toHaveAttribute('href', '#/proof');
  expect(await page.locator('#poster').evaluate((e: HTMLImageElement) => e.complete && e.naturalWidth > 600)).toBe(true);
  await page.getByRole('button', { name: 'where it was last seen' }).click();
  await run(page, 0.2);
  if (await page.locator('#skip').isVisible()) { // the recorded film plays
    await expect(page.locator('#tag')).toHaveText('Recorded from the live app');
    await page.locator('#skip').click();
    await run(page, 0.2);
  }
  await expect(page.locator('#say')).toContainText('It drifted 69.7 km. The app was 5.4 km off and found it. A search where it was last seen would have missed it.');
  expect(asked.filter((u) => /three|boat\.bin|wood\.webp/.test(u))).toEqual([]);
  expect(problems).toEqual([]);
});

test('without 3D: the proof', async ({ page }) => {
  const { problems } = await open(page, '#/proof');
  await run(page, 45);
  const panel = page.locator('#proof');
  await expect(panel.locator('tbody tr').first()).toContainText('55');
  await expect(panel.locator('tbody tr').first()).toContainText('79');
  await expect(page.locator('#rerun')).toHaveText(/^All 173 run again just now on this device, in [\d.]+ ms: 55 found where last seen, 79 by the app\.$/);
  // A light answers to a click, at the place where it is drawn.
  const p = await page.evaluate(() => { const { proof } = (window as unknown as Win).lastSeen; return proof.world.toScreen(69.1, 0) && proof.world.toScreen(0, 0)!; });
  await page.mouse.click(p!.x, p!.y);
  await run(page, 0.2);
  await expect(page.locator('#one')).toContainText('It drifted');
  await page.keyboard.press('ArrowRight');
  await run(page, 0.2);
  await expect(page.locator('#one')).toContainText('The app was');
  expect(problems).toEqual([]);
});

test('without 3D: the search tool plans, and its card prints', async ({ page }) => {
  const { problems } = await open(page, '#/search');
  await page.waitForFunction(() => (window as unknown as Win).lastSeen.tool.done.length > 0);
  await page.evaluate(() => (window as unknown as Win).lastSeen.tool.skip());
  await run(page, 0.5);
  await expect(page.locator('#call')).toContainText('Call the coast guard or rescue service first.');
  await expect(page.locator('#search h2')).toContainText('Go to 24° 09.8′ N, 66° 22.3′ E');
  await page.locator('[data-go=card]').click();
  const legs = await page.evaluate(() => (window as unknown as Win).lastSeen.tool.done[0].plan.legs.length);
  await expect(page.locator('#card article tbody tr')).toHaveCount(legs);
  expect(problems).toEqual([]);
});

test('without 3D: a guess on a real buoy, all three searches, a score', async ({ page }) => {
  const { problems } = await open(page, '#/beat?buoy=4301639');
  await page.waitForFunction(() => !!(window as unknown as { lastSeen: { beat: { round: unknown } } }).lastSeen.beat.round);
  await run(page, 2);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  await run(page, 16);
  await expect(page.locator('#say')).toContainText('The sea carried it 23.7 km in 24 hours.');
  await expect(page.locator('#say')).toContainText(/The app\s*found after 93 km/);
  await expect(page.locator('.score')).toHaveText('You 0, last seen 0, app 1 of 1');
  expect(problems).toEqual([]);
});
