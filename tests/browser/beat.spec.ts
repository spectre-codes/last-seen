// "Can you beat the app?" on real buoys: mouse, finger, keyboard, and the version without 3D.
import { expect, test, type Page } from '@playwright/test';

interface Win { frame(dt: number, draw?: boolean): void; lastSeen: { game: { score: { of: number; you: number; seen: number; app: number } }; beat: { round: { case: { platform_code: string }; truth: [number, number]; app: { centre: [number, number]; found: boolean }; seen: { found: boolean } } | null; you: { centre: [number, number]; found: boolean } | null; aim: { at: [number, number] } | null; spot(p: [number, number]): { x: number; y: number } | null } } }
const problems: string[] = [];
async function open(page: Page, hash = '#/beat'): Promise<void> {
  problems.length = 0;
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(e.message));
  await page.routeWebSocket(/.*/, () => {});
  await page.goto(`?step&quality=low${hash}`);
  await page.waitForFunction(() => document.documentElement.dataset.ready === 'yes' && !!(window as unknown as Win).lastSeen.beat.round);
}
const run = (page: Page, s: number) => page.evaluate((s) => { const w = window as unknown as Win; for (let t = 0; t < s; t += 1 / 30) w.frame(1 / 30, false); for (let i = 0; i < 4; i++) w.frame(0.01); }, s);
const spot = (page: Page, what: 'app' | 'truth') => page.evaluate((what) => { const { beat } = (window as unknown as Win).lastSeen; return beat.spot(what === 'app' ? beat.round!.app.centre : beat.round!.truth)!; }, what);
const say = (page: Page) => page.locator('#say');

test('nothing is given away before the tap; then three searches, the buoy with its number and date, and a score', async ({ page }) => {
  await open(page, '#/beat?buoy=4301639');
  await run(page, 3);
  await expect(say(page)).toContainText('A buoy was lost here. Where would you search a day later?');
  const before = await page.locator('main').innerText() + await page.locator('#labels').innerText();
  expect(before).not.toMatch(/4301639|The app|23\.7/);
  await page.mouse.click(...Object.values(await spot(page, 'truth')) as [number, number]);
  await run(page, 16);
  await expect(say(page)).toContainText('The sea carried it 23.7 km in 24 hours.');
  await expect(say(page)).toContainText(/You\s*found after \d+ km/);
  await expect(say(page)).toContainText(/Last seen\s*not found, 15\.1 km away at best/);
  await expect(say(page)).toContainText(/The app\s*found after 93 km/);
  await expect(page.locator('.score')).toHaveText('You 1, last seen 0, app 1 of 1');
  await expect(page.locator('#tag')).toContainText('Real data: NOAA buoy 4301639, 16 June 2026');
  // The three lines have the same size and the same light, whoever won.
  const looks = await page.locator('.three span').evaluateAll((e) => new Set(e.map((s) => { const c = getComputedStyle(s); return [c.fontSize, c.color, c.opacity, c.fontWeight].join(); })).size);
  expect(looks).toBe(1);
  // Another one, and the score goes on. A second tap on the same buoy changes nothing.
  await page.mouse.click(1000, 300);
  await run(page, 0.2);
  await expect(page.locator('.score')).toHaveText('You 1, last seen 0, app 1 of 1');
  await page.getByRole('button', { name: 'Try another buoy' }).click();
  await run(page, 1);
  await page.mouse.click(300, 400);
  await run(page, 16);
  await expect(page.locator('.score')).toHaveText(/^You [12], last seen [01], app [12] of 2$/);
  expect(problems).toEqual([]);
});

test('before the tap a place shows what it costs, and gives nothing away', async ({ page }) => {
  await open(page, '#/beat?buoy=4301639');
  await run(page, 1);
  for (let i = 0; i < 15; i++) await page.keyboard.press('ArrowRight');
  await run(page, 0.2);
  await expect(page.locator('#labels')).toContainText('30 km to get there');
  await expect(page.locator('#labels')).toContainText('90 km left to search');
  await page.mouse.move(500, 420);
  await run(page, 0.2);
  await expect(page.locator('#labels')).toContainText(/\d+ km to get there/);
  expect(await page.locator('main').innerText()).not.toMatch(/4301639|The app|23\.7/);
  // The picture is the same for every buoy: only the foam differs.
  const shot = () => page.evaluate(() => JSON.stringify((window as unknown as { lastSeen: { beat: { shot: unknown } } }).lastSeen.beat.shot));
  const first = await shot();
  await page.evaluate(() => (window as unknown as { lastSeen: { game: { next(id: string): void } } }).lastSeen.game.next('7810646'));
  await run(page, 0.5);
  expect(await shot()).toBe(first);
  expect(problems).toEqual([]);
});

test('the current carries the boat, both boats search, it ends beside the real buoy, and the score counts once', async ({ page }) => {
  await open(page, '#/beat?buoy=4301639');
  await run(page, 1);
  type Parts = { lastSeen: { tale: { p: { float: { on: boolean; x: number; y: number }; boat: { x: number; y: number; size: number; away: boolean } } }; answer: { truth: [number, number] }; beat: { round: { truth: [number, number] }; yours: { group: { visible: boolean } } } } };
  const now = () => page.evaluate(() => { const l = (window as unknown as Parts).lastSeen; const { float: f, boat: b } = l.tale.p; return { buoy: f.on, at: [f.x, f.y], boat: !b.away, size: b.size, far: Math.hypot(b.x, b.y), yours: l.beat.yours.group.visible, real: l.beat.round?.truth, film: l.answer.truth }; });
  const names = () => page.locator('.label').evaluateAll((e) => e.filter((x) => (x as HTMLElement).style.opacity === '1').map((x) => x.textContent));
  expect(await now()).toMatchObject({ buoy: false, boat: true, yours: false, far: 0 });
  await page.mouse.click(300, 400);
  await run(page, 1.5);
  const early = await now();
  expect(await names()).toContain('Drifting');
  await run(page, 3);
  expect((await now()).far).toBeGreaterThan(early.far * 1.5);
  await expect(page.locator('#num')).toContainText('hours later');
  await run(page, 3);
  expect(await now()).toMatchObject({ buoy: false, boat: true, yours: true });
  expect(await names()).toEqual(expect.arrayContaining(['Your boat', 'The app\u2019s boat']));
  await expect(page.locator('#num')).toContainText('of diesel left');
  await run(page, 9);
  const end = await now();
  expect(end).toMatchObject({ buoy: true, boat: false, yours: false });
  expect(end.at).toEqual(end.real);
  await page.getByRole('button', { name: 'Watch it again' }).click();
  await run(page, 1);
  expect(await now()).toMatchObject({ buoy: false, boat: true });
  await run(page, 16);
  await expect(page.locator('.score')).toHaveText('You 0, last seen 0, app 1 of 1');
  // The film gets its boat and its buoy back.
  await page.evaluate(() => { location.hash = '#/proof'; });
  await page.waitForTimeout(600);
  const back = await now();
  expect(back.at).toEqual(back.film);
  expect(back).toMatchObject({ size: 1, yours: false });
  expect(problems).toEqual([]);
});

test('a loss of the app is shown like a win, by keyboard alone', async ({ page }) => {
  await open(page, '#/beat?buoy=7810646');
  await run(page, 1);
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowUp');
  await run(page, 0.2);
  expect(await page.evaluate(() => (window as unknown as Win).lastSeen.beat.aim!.at)).toEqual([12, 2]);
  await expect(page.getByRole('button', { name: 'Search here' })).toBeVisible();
  await page.keyboard.press('Enter');
  await run(page, 16);
  expect(await page.evaluate(() => (window as unknown as Win).lastSeen.beat.you!.centre)).toEqual([12, 2]);
  await expect(say(page)).toContainText('The sea carried it 171.7 km in 24 hours.');
  await expect(say(page)).toContainText(/The app\s*not found, 1\d\d\.\d km away at best/);
  await expect(page.locator('.score')).toHaveText('You 0, last seen 0, app 0 of 1');
  expect(problems).toEqual([]);
});

test('the film ends with it', async ({ page }) => {
  await page.routeWebSocket(/.*/, () => {});
  await page.goto('?step&quality=low');
  await page.waitForFunction(() => document.documentElement.dataset.ready === 'yes');
  await page.evaluate(() => { const w = window as unknown as Win & { lastSeen: { tale: { phase: string; t: number; skip(): void } } }; w.lastSeen.tale.skip(); for (let n = 0; n < 6000 && !(w.lastSeen.tale.phase === 'end' && w.lastSeen.tale.t > 6); n++) w.frame(1 / 30, false); for (let n = 0; n < 4; n++) w.frame(0.001); });
  await page.waitForTimeout(700);
  await expect(page.locator('#acts > button').nth(1)).toHaveText('Another real buoy. Can you beat the app?');
  await page.locator('#acts > button').nth(1).click();
  await page.waitForFunction(() => !!(window as unknown as Win).lastSeen.beat.round);
  await run(page, 1);
  await expect(say(page)).toContainText('A buoy was lost here.');
});

test.describe('by finger', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('one tap is enough, and nothing is cut off', async ({ page }) => {
    await open(page, '#/beat?buoy=7810887');
    await run(page, 2);
    await page.touchscreen.tap(90, 480);
    await run(page, 16);
    await expect(page.locator('.score')).toHaveText(/^You [01], last seen 0, app 1 of 1$/);
    await page.waitForTimeout(500);
    const bad = await page.evaluate(() => [...document.querySelectorAll('#say, #tag, #acts button, .label')].filter((e) => { const r = e.getBoundingClientRect(); return +getComputedStyle(e).opacity > 0 && r.width > 0 && (r.left < 0 || r.top < 0 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1); }).map((e) => e.textContent));
    expect(bad).toEqual([]);
    const [tag, words] = await Promise.all([page.locator('#tag').boundingBox(), say(page).boundingBox()]);
    expect(tag!.y + tag!.height).toBeLessThanOrEqual(words!.y + 1);
    expect(problems).toEqual([]);
  });
});
