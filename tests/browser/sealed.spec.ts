// The sealed rounds, with a made-up fixture in place of the real files: what is open is called open, what is scored is
// counted, a changed file is noticed, without the live files the stored copy is shown as one, and without data nothing.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

interface Win { frame(dt: number, draw?: boolean): void; lastSeen: { rounds: { t: number; lights: { lit: Float32Array } | null; sheet: unknown } } }
const fx = JSON.parse(readFileSync(new URL('../fixtures/sealed-fixture.json', import.meta.url), 'utf8')) as { open: object; partial: object; file: string; scores: object };
test.use({ timezoneId: 'UTC' });

async function repo(page: Page, index: object | null, file = fx.file, older = ''): Promise<void> {
  await page.route(/raw\.githubusercontent\.com/, async (r) => {
    const path = new URL(r.request().url()).pathname;
    const body = path.endsWith('index.json') ? index && JSON.stringify(index) : path.includes('/rounds/2029') ? older : path.includes('/rounds/') ? file : JSON.stringify(fx.scores);
    if (!body) { await r.fulfill({ status: 404, body: 'no' }); return; }
    await r.fulfill({ body, contentType: 'text/plain', headers: { 'access-control-allow-origin': '*' } });
  });
}
async function open(page: Page, now: string): Promise<void> {
  await page.clock.setFixedTime(new Date(now));
  await page.routeWebSocket(/.*/, () => {});
  await page.goto('?step&quality=low#/sealed');
  await page.waitForFunction(() => document.documentElement.dataset.ready === 'yes');
}
const run = (page: Page, s: number) => page.evaluate((s) => { const w = window as unknown as Win; for (let t = 0; t < s; t += 1 / 30) w.frame(1 / 30, false); for (let i = 0; i < 4; i++) w.frame(0.01); return Array.from(w.lastSeen.rounds.lights?.lit ?? []).filter((v) => v > 0.4).length; }, s);
const loaded = (page: Page) => page.waitForFunction(() => (window as unknown as Win).lastSeen.rounds.sheet);

test('an open round: no result, no light, and a guess that stays on this device', async ({ page }) => {
  await repo(page, fx.open);
  await open(page, '2030-01-01T08:00:00Z');
  await loaded(page);
  expect(await run(page, 7)).toBe(0);
  const box = page.locator('#sealed');
  await expect(box).toContainText('0 of 12 answers are in.');
  await expect(box).toContainText('The day is not over yet. There is no result to show, so we show none.');
  await expect(box).toContainText('Was it changed later? No:');
  await expect(page.locator('#tag')).toHaveText(/^Model: 12 predictions, sealed in advance/);
  await expect(box.locator('table')).toHaveCount(0);
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Lock your own guess' }).click();
  await run(page, 0.3);
  await page.waitForTimeout(500);
  await expect(page.locator('#say')).toHaveText('Buoy FIXTURE0. Tap where it will be.');
  await page.mouse.click(800, 300);
  await run(page, 0.3);
  await expect(page.locator('#sealed-one')).toContainText('Your guess for buoy FIXTURE0');
  await expect(page.locator('#sealed-one')).toContainText('The answer comes after');
  const told = await page.locator('#sealed-one').innerText();
  // It is there again after a reload, and after the day it is measured.
  await page.reload();
  await page.waitForFunction(() => document.documentElement.dataset.ready === 'yes');
  await loaded(page);
  await run(page, 7);
  expect((await page.locator('#sealed-one').innerText()).slice(0, 60)).toBe(told.slice(0, 60));
  await page.unroute(/raw\.githubusercontent\.com/);
  await repo(page, fx.partial);
  await page.clock.setFixedTime(new Date('2030-01-02T12:00:00Z'));
  await page.reload();
  await page.waitForFunction(() => document.documentElement.dataset.ready === 'yes');
  await loaded(page);
  await run(page, 9);
  await expect(page.locator('#sealed-one')).toContainText(/You were \d+\.\d km off\./);
});

test('a round with some answers: as many lights as finds, and what is open is said', async ({ page }) => {
  await repo(page, fx.partial);
  await open(page, '2030-01-02T12:00:00Z');
  await loaded(page);
  expect(await run(page, 9)).toBe(3);
  const box = page.locator('#sealed');
  await expect(box.locator('tbody tr').first()).toHaveText('Found33');
  await expect(box).toContainText('5 answers so far');
  await expect(box).toContainText('6 still open. 1 sent no position in time');
  await expect(box.getByRole('button', { name: 'No buoy is open for a guess now' })).toBeDisabled();
  await page.locator('#sea').focus();
  await page.keyboard.press('ArrowRight');
  await run(page, 0.2);
  await expect(page.locator('#sealed-one')).toContainText('The app was 1.0 km off and found it.');
});

test('two rounds, none answered: said in the right tense, no totals of nothing, and the other one can be opened', async ({ page }) => {
  // The day before, made from the same fixture.
  const back = (s: string): string => s.replaceAll('2030-01-01T', '2029-12-31T').replaceAll('2030-01-02T', '2030-01-01T');
  const older = back(fx.file).replace(/"lat_pred":10(\.\d+)?/g, (_, d?: string) => `"lat_pred":${10 - Number(`0${d ?? ''}`)}`); // these go south
  const index = fx.open as { rounds: object[] };
  const first = { ...JSON.parse(back(JSON.stringify(index.rounds[0]))) as object, sha256: createHash('sha256').update(older).digest('hex') };
  await repo(page, { ...index, rounds: [first, ...index.rounds] }, fx.file, older);
  await open(page, '2030-01-01T08:00:00Z');
  await loaded(page);
  await run(page, 7);
  const box = page.locator('#sealed');
  await expect(box).toContainText('The first answer is due Wed 2 Jan, 02:17');
  await expect(box).toContainText('2 rounds so far, no answer scored yet.');
  await expect(box).not.toContainText('0 scored');
  // The two labels keep clear of each other.
  const clear = async (): Promise<void> => {
    await page.locator('#sea').focus();
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('ArrowRight');
      await run(page, 0.1);
      const [a, b] = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('#labels .label')].filter((e) => e.style.opacity === '1' && e.textContent).map((e) => e.getBoundingClientRect()).map((r) => [r.top, r.bottom, r.left, r.right]));
      expect(a[0] >= b[1] || b[0] >= a[1] || a[2] >= b[3] || b[2] >= a[3]).toBe(true);
    }
  };
  await clear();
  await box.getByRole('button', { name: 'Mon 31 Dec, 05:17' }).click();
  await page.waitForFunction(() => (window as unknown as { lastSeen: { rounds: { sheet: { round: { round_id: string } } } } }).lastSeen.rounds.sheet.round.round_id.startsWith('2029'));
  await run(page, 7);
  await clear();
  await expect(box).toContainText('On Mon 31 Dec, 05:17 the app wrote down');
  await expect(box).toContainText('The first answer was due Tue 1 Jan, 02:17');
  await expect(box).toContainText('Was it changed later? No:');
});

test('a changed file is called out', async ({ page }) => {
  await repo(page, fx.partial, fx.file.replace('"lat_pred":10,', '"lat_pred":10.01,'));
  await open(page, '2030-01-02T12:00:00Z');
  await loaded(page);
  await run(page, 9);
  await expect(page.locator('#sealed')).toContainText('Do not trust this round.');
});

test('the live files cannot be loaded: the stored copy, said to be one, with the first round scored', async ({ page }) => {
  await repo(page, null);
  await open(page, '2026-12-27T12:00:00Z');
  await loaded(page);
  expect(await run(page, 12)).toBe(48);
  const box = page.locator('#sealed');
  await expect(box.locator('h2')).toHaveText('105 predictions, locked before the answers existed');
  await expect(box).toContainText('Stored copy of 26 December 2026. The live files did not load.');
  await expect(box.locator('thead')).toContainText('105 of 105 answers are in');
  await expect(box.locator('tbody tr').first()).toHaveText('Found3248');
  await expect(box).toContainText('Was it changed later? No:');
  await expect(page.locator('#tag')).toContainText('Stored copy of 26 December 2026');
  const file = await box.getByRole('link', { name: 'The file' }).getAttribute('href');
  expect((await page.request.get(new URL(file!, page.url()).href)).ok()).toBe(true);
  // As soon as the live files are there, they are the ones shown.
  await page.unroute(/raw\.githubusercontent\.com/);
  await repo(page, fx.partial);
  await box.getByRole('button', { name: 'Try again' }).click();
  await page.waitForFunction(() => (window as unknown as { lastSeen: { rounds: { sheet: { stored: boolean } | null } } }).lastSeen.rounds.sheet?.stored === false);
  await run(page, 9);
  await expect(box).not.toContainText('Stored copy');
  await expect(box).toContainText('5 answers so far');
});

for (const [name, index] of [['cannot be loaded', null], ['has another form', { schema: 'something else' }]] as const) {
  test(`no data is said plainly and nothing is made up: ${name}`, async ({ page }) => {
    await repo(page, index);
    await page.route(/last-seen\/sealed\//, (r) => r.fulfill({ status: 404, body: 'no' }));
    await open(page, '2030-01-02T12:00:00Z');
    await expect(page.locator('#sealed h2')).toHaveText('No live data');
    expect(await run(page, 9)).toBe(0);
    await expect(page.locator('#tag')).toHaveText('');
    expect(await page.locator('#sealed').innerText()).not.toMatch(/\d+ (predictions|answers|of)/);
  });
}
