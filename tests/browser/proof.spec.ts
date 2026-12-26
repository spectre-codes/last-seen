// The scene with the 173 lights: what it says is what it shows, and what it shows is the test table.
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

interface Win { frame(dt: number, draw?: boolean): void; lastSeen: { proof: { t: number; picked: number | null; lights: { lit: Float32Array }; world: { toScreen(x: number, y: number): { x: number; y: number } | null } } } }
const problems: string[] = [];
async function open(page: Page, hash = '#/proof'): Promise<void> {
  problems.length = 0;
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(e.message));
  await page.routeWebSocket(/.*/, () => {});
  await page.goto(`?step&quality=low${hash}`);
  await page.waitForFunction(() => document.documentElement.dataset.ready === 'yes');
}
async function until(page: Page, t: number): Promise<{ num: string; under: string; say: string; tag: string; lit: number }> {
  await page.evaluate((t) => { const w = window as unknown as Win; const { proof } = w.lastSeen; for (let n = 0; n < 4000 && proof.t < t; n++) w.frame(1 / 30, false); for (let n = 0; n < 4; n++) w.frame(0.001); }, t);
  await page.waitForTimeout(650);
  return page.evaluate(() => {
    const on = (id: string): string => { const e = document.getElementById(id)!; return e.classList.contains('off') ? '' : e.innerText; };
    const { lit } = (window as unknown as Win).lastSeen.proof.lights;
    const [num, ...under] = on('num').split('\n');
    return { num, under: under.join(' ').trim(), say: on('say'), tag: on('tag'), lit: lit.filter((v) => v > 0.5).length };
  });
}

test('told once: 55, then 79, then what is lost, and as many lights burn as the number says', async ({ page }) => {
  await open(page);
  expect((await until(page, 3)).say).toBe('173 real buoys. All drawn from the same starting point.');
  const a = await until(page, 10.5);
  expect([a.num, a.under, a.lit]).toEqual(['55', 'found, none farther than 16 km', 55]);
  expect((await until(page, 14)).say).toBe('118 were not there.');
  const b = await until(page, 26.5);
  expect([b.num, b.under, b.say, b.lit]).toEqual(['79', 'found, the farthest at 77 km', '', 79]);
  const c = await until(page, 30.5);
  expect([c.num, c.say, c.lit]).toEqual(['46', 'Within 10 km, the simple search wins.', 46]);
  const d = await until(page, 33.5);
  expect([d.num, d.say, d.lit]).toEqual(['24', 'Within 10 km, the simple search wins.', 24]);
  const e = await until(page, 37.5);
  expect([e.num, e.under, e.lit]).toEqual(['94', 'never found by the app', 0]);
  expect(problems).toEqual([]);
});

for (const [name, viewport] of [['a small laptop', { width: 1366, height: 650 }], ['a phone', { width: 390, height: 844 }]] as const) {
  test(`at rest, ${name}: the table, the two searches, a group, one buoy, and nothing cut off`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const asked: string[] = [];
    page.on('request', (q) => asked.push(q.url()));
    await open(page);
    await until(page, 5);
    await page.getByRole('button', { name: 'Skip to the answer' }).click();
    await until(page, 43);
    const box = page.locator('#proof');
    const cells = await box.locator('tbody tr[data-by]').evaluateAll((r) => r.map((e) => [...e.children].map((c) => (c as HTMLElement).innerText.trim()).join(' ')));
    expect(cells).toEqual(['All 173 55 79', 'Under 10 km 48 46 24', '10 to 20 km 55 9 29', 'Over 20 km 70 0 26', 'Under 10 km 25 16 14', '10 to 20 km 67 26 36', 'Over 20 km 81 13 29']);
    await expect(box.locator('#fresh')).toHaveText('One check failed. On 68 buoys never used before, the app found 16, the last seen point 18. A small sample; the 2022 test below is much larger. Result file');
    await expect(box.locator('#fresh a')).toHaveAttribute('href', 'https://github.com/spectre-codes/last-seen-sealed/blob/main/research/new_days/results.json');
    const lit = () => page.evaluate(() => { const w = window as unknown as Win; for (let i = 0; i < 40; i++) w.frame(1 / 30, i > 37); return w.lastSeen.proof.lights.lit.filter((v) => v > 0.5).length; });
    expect(await lit()).toBe(79);
    await box.getByRole('button', { name: 'last seen' }).click();
    expect(await lit()).toBe(55);
    await box.getByRole('button', { name: 'Under 10 km' }).first().click();
    expect(await lit()).toBe(46);
    await box.getByRole('button', { name: 'Under 10 km' }).first().click();
    // One buoy, by keyboard and by hand.
    await page.locator('#sea').focus();
    await page.keyboard.press('ArrowLeft');
    await lit();
    await expect(page.locator('#one')).toContainText('It drifted 171.7 km in 24 hours.');
    await expect(page.locator('#one')).toContainText('The app: not found.');
    const spot = await page.evaluate(() => { const { proof } = (window as unknown as Win).lastSeen; proof.picked = null; return proof.world.toScreen(0, 0)!; });
    await page.mouse.click(spot.x, spot.y);
    await lit();
    await expect(page.locator('#one')).toContainText(/^Buoy \d+, .+ It drifted \d+\.\d km/);
    // Everything can be reached: inside the page, or inside the panel's own scroll.
    const cut = await box.evaluate((e) => { const r = e.getBoundingClientRect(); return { inside: r.top >= -1 && r.bottom <= innerHeight + 1 && r.left >= -1 && r.right <= innerWidth + 1, scrolls: getComputedStyle(e).overflowY === 'auto', over: e.scrollHeight - e.clientHeight, wide: e.scrollWidth - e.clientWidth }; });
    console.log(name, cut);
    expect(cut.inside).toBe(true);
    expect(cut.wide).toBeLessThanOrEqual(1);
    if (!cut.scrolls) expect(cut.over).toBeLessThanOrEqual(1);
    // Under it the drifts of 2022, as the result file has them. On a laptop the 173 fit without scrolling and the next heading shows.
    const r = JSON.parse(readFileSync('data/big-test-2022/result.json', 'utf8')) as { cases: number; last_seen: { found: number }; app: { found: number }; by_true_drift: { name: string; cases: number; last_seen: number; app: number }[] };
    const n = (v: number): string => v.toLocaleString('en-US');
    expect(await box.locator('#big tbody tr:not(.by)').evaluateAll((e) => e.map((t) => [...t.children].map((c) => (c as HTMLElement).innerText.trim()).join(' ')))).toEqual([['All', n(r.cases), n(r.last_seen.found), n(r.app.found)].join(' '), ...r.by_true_drift.map((b) => [b.name, n(b.cases), n(b.last_seen), n(b.app)].join(' '))]);
    const light = await box.locator('#big td.more, table:first-of-type tbody td.more').evaluateAll((e) => [...new Set(e.map((c) => { const s = getComputedStyle(c); return [s.fontSize, s.color, s.fontWeight].join(); }))]);
    expect(light).toHaveLength(1);
    await box.evaluate((e) => { e.scrollTop = 0; });
    if (viewport.width > 700) { await expect(page.locator('#proof [data-go=again]')).toBeInViewport({ ratio: 1 }); await expect(page.locator('#big-title')).toBeInViewport({ ratio: 0.5 }); }
    await page.locator('#proof .rooms a').last().scrollIntoViewIfNeeded();
    await expect(page.locator('#proof .rooms a').last()).toBeInViewport({ ratio: 1 });
    expect(asked.filter((u) => /i8\.gz|\.csv/.test(u))).toEqual([]);
    expect(problems).toEqual([]);
  });
}

test('from the film to the proof and back', async ({ page }) => {
  await open(page, '');
  await page.evaluate(() => { const w = window as unknown as Win & { lastSeen: { tale: { phase: string; t: number; skip(): void } } }; w.lastSeen.tale.skip(); for (let n = 0; n < 6000 && !(w.lastSeen.tale.phase === 'end' && w.lastSeen.tale.t > 6); n++) w.frame(1 / 30, false); for (let n = 0; n < 4; n++) w.frame(0.001); });
  await page.waitForTimeout(700);
  await page.getByRole('button', { name: 'One buoy proves nothing. See all 173.' }).click();
  await page.waitForTimeout(600);
  expect(page.url()).toContain('#/proof');
  expect((await until(page, 3)).say).toContain('173 real buoys.');
  await page.evaluate(() => { location.hash = ''; });
  await page.waitForTimeout(600);
  await page.evaluate(() => { for (let n = 0; n < 4; n++) (window as unknown as Win).frame(0.01); });
  await page.waitForTimeout(400);
  await expect(page.locator('#say')).toContainText('It drifted 69.7 km.');
  expect(problems).toEqual([]);
});
