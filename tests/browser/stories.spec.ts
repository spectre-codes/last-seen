// The second and third story: played to the end, with their own numbers, and reached from the rest of the app.
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

interface Row { platform_code: string; true_disp_km: string; miss_pred_km: string; found_a_120: string; found_b_120_transit: string }
interface Win { frame(dt: number, draw?: boolean): void; lastSeen: { tale: { phase: string; t: number; search(): void }; world: { sunAlt: number }; proof: { skip(): void } } }
// What the original evaluation, written in Python, says about each buoy.
const [head, ...lines] = readFileSync(new URL('../../data/last_seen_test_buoys.csv', import.meta.url), 'utf8').trim().split(/\r?\n/).map((l) => l.split(','));
const row = (id: string): Row => Object.fromEntries(lines.find((l) => l.includes(id))!.map((v, i) => [head[i], v])) as unknown as Row;
const yes = (v: string): boolean => /^(true|1)$/i.test(v);

const open = async (page: Page, hash: string): Promise<string[]> => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.routeWebSocket(/.*/, () => {});
  await page.goto(`?step&quality=low${hash}`);
  await page.waitForFunction(() => document.documentElement.dataset.ready === 'yes');
  return errors;
};
const until = (page: Page, phase: string, t: number) => page.evaluate(([phase, t]) => {
  const w = window as unknown as Win;
  const { tale } = w.lastSeen;
  for (let i = 0; i < 6000 && !(tale.phase === phase && tale.t >= (t as number)); i++) {
    if (tale.phase === 'opening') tale.search();
    w.frame(1 / 30, false);
  }
  w.frame(0.001);
  return tale.phase;
}, [phase, t]);

for (const [key, id, hours] of [['pacific', '5501724', 15], ['atlantic', '7810646', 8]] as const) {
  test(`${key}: its own buoy, its own day, and the result of the evaluation, won or lost`, async ({ page }) => {
    const errors = await open(page, `#/${key}`);
    const r = row(id);
    expect(await until(page, 'lost', 13)).toBe('lost');
    expect(await page.evaluate(() => (window as unknown as Win).lastSeen.world.sunAlt)).toBeLessThan(-9);
    expect(await until(page, 'end', 7)).toBe('end');
    const sun = await page.evaluate(() => (window as unknown as Win).lastSeen.world.sunAlt);
    expect(sun).toBeGreaterThan(1);
    expect(sun).toBeLessThan(8);
    await page.waitForTimeout(700);
    const say = await page.locator('#say').innerText();
    const num = (re: RegExp): number => +say.match(re)![1];
    expect(Math.abs(num(/It drifted ([\d.]+) km/) - +r.true_disp_km)).toBeLessThan(0.06);
    expect(Math.abs(num(/The app was ([\d.]+) km off/) - +r.miss_pred_km)).toBeLessThan(0.06);
    expect(say).toContain(yes(r.found_b_120_transit) ? 'and found it.' : 'and missed it.');
    expect(yes(r.found_a_120)).toBe(false);
    expect(say).toContain(yes(r.found_b_120_transit) ? 'A search where it was last seen would have missed it.' : 'A search where it was last seen would have missed it too.');
    expect(say).toContain(`played ${hours} hours later so that it ends at sunrise`);
    const notes = await page.locator('#notes').textContent();
    expect(notes).toContain(`We play the missing boat's day ${hours} hours later than the data`);
    expect(notes).toContain(`number ${id}`);
    expect(errors).toEqual([]);
  });
}

test('from one story to the next, and from its light among the 173', async ({ page }) => {
  await open(page, '');
  await until(page, 'end', 7);
  await page.waitForTimeout(700);
  await Promise.all([page.waitForEvent('load'), page.getByRole('button', { name: 'The Pacific story' }).click()]);
  await page.waitForFunction(() => document.documentElement.dataset.ready === 'yes');
  expect(page.url()).toContain('#/pacific');
  await expect(page.locator('#notes')).toContainText('number 5501724');
  // The other parts open without a reload, over whichever sea is loaded.
  await page.evaluate(() => { location.hash = '#/proof'; });
  await page.waitForTimeout(500);
  await page.evaluate(() => { const w = window as unknown as Win; w.frame(0.01); w.lastSeen.proof.skip(); for (let i = 0; i < 60; i++) w.frame(1 / 30, i > 57); });
  await page.locator('#sea').focus();
  await page.keyboard.press('ArrowLeft'); // the farthest: the day the app failed
  await page.evaluate(() => (window as unknown as Win).frame(0.01));
  await expect(page.locator('#one')).toContainText('Buoy 7810646');
  await expect(page.locator('#one')).toContainText('171.7 km');
  await Promise.all([page.waitForEvent('load'), page.locator('#one a').click()]);
  await page.waitForFunction(() => document.documentElement.dataset.ready === 'yes');
  await expect(page.locator('#notes')).toContainText('chosen because the model failed on it. Of the 173 it is the worst miss.');
});
