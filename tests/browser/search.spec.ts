// The working tool: it opens on an example, plans from real data, says no when it must, and prints one card in two languages.
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

interface Win { frame(dt: number, draw?: boolean): void; lastSeen: { tool: { t: number; done: { plan: { share: number; legs: { trueDeg: number; minutes: number }[] } }[]; skip(): void } } }
const example = JSON.parse(readFileSync(new URL('../../src/data/example.json', import.meta.url), 'utf8')) as { sea: { hours_utc: string[]; marine_stencil: Record<string, { vel_kmh: number[]; dir_deg: number[] }>; wind: { speed_ms: number[]; dir_deg: number[] }; waves: { height_m: number[]; dir_deg: number[]; period_s: number[] } } };
const problems: string[] = [];
test.use({ timezoneId: 'Asia/Karachi' });

/** Answers like the data service does, from the stored example. `holes`: stencil points without data. */
async function service(page: Page, holes: string[] = [], down = false): Promise<string[]> {
  const asked: string[] = [];
  await page.route(/open-meteo\.com/, async (r) => {
    const u = new URL(r.request().url());
    asked.push(u.toString());
    if (down) { await r.abort(); return; }
    const { sea } = example;
    const from = Date.parse(u.searchParams.get('start_hour')! + ':00Z');
    const n = Math.min((Date.parse(u.searchParams.get('end_hour')! + ':00Z') - from) / 3.6e6 + 1, 400);
    const time = Array.from({ length: n }, (_, i) => new Date(from + i * 3.6e6).toISOString().slice(0, 16));
    const loop = (v: number[]): number[] => time.map((_, i) => v[i % v.length]);
    const vars = u.searchParams.get('hourly')!;
    const body = vars.startsWith('ocean')
      ? ['C', 'N', 'S', 'E', 'W'].map((t) => ({ hourly: { time, ocean_current_velocity: holes.includes(t) ? time.map(() => null) : loop(sea.marine_stencil[t].vel_kmh), ocean_current_direction: holes.includes(t) ? time.map(() => null) : loop(sea.marine_stencil[t].dir_deg) } }))
      : vars.startsWith('wave') ? { hourly: { time, wave_height: loop(sea.waves.height_m), wave_direction: loop(sea.waves.dir_deg), wave_period: loop(sea.waves.period_s) } }
        : { hourly: { time, wind_speed_10m: loop(sea.wind.speed_ms), wind_direction_10m: loop(sea.wind.dir_deg) } };
    await r.fulfill({ json: body, headers: { 'access-control-allow-origin': '*' } });
  });
  return asked;
}
async function open(page: Page, hash = '#/search'): Promise<void> {
  problems.length = 0;
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(e.message));
  await page.routeWebSocket(/.*/, () => {});
  await page.goto(`?step&quality=low${hash}`);
  await page.waitForFunction(() => document.documentElement.dataset.ready === 'yes');
}
async function rest(page: Page): Promise<void> {
  await page.waitForFunction(() => (window as unknown as Win).lastSeen.tool.done.length > 0);
  await page.evaluate(() => { const w = window as unknown as Win; w.lastSeen.tool.skip(); for (let i = 0; i < 4; i++) w.frame(0.02); });
  await expect(page.locator('#search h2')).toContainText('Go to');
  await page.waitForTimeout(700);
}

test('opens on the example without asking anybody, and the card has every leg in both languages', async ({ page }) => {
  const asked = await service(page);
  await open(page);
  await expect(page.locator('#call')).toContainText('Call the coast guard or rescue service first.');
  await rest(page);
  expect(asked).toEqual([]);
  await expect(page.locator('#tag')).toHaveText('Practice. Not a rescue service.\nCalculated: the search, no boat went out');
  await expect(page.locator('#search')).toContainText('has not been tested on real boats');
  await expect(page.locator('#search')).toContainText('does not say that it is safe to go');
  await page.locator('[data-go=card]').click();
  const card = page.locator('#card article');
  const legs = await page.evaluate(() => (window as unknown as Win).lastSeen.tool.done[0].plan.legs.length);
  await expect(card.locator('tbody tr')).toHaveCount(legs);
  await expect(card).toContainText('Example. Not a real incident.');
  await expect(card).toContainText('مثال۔ یہ حقیقی واقعہ نہیں ہے۔');
  await expect(card).toContainText('سب سے پہلے کوسٹ گارڈ');
  expect(await card.locator('[lang=ur]').first().evaluate((e) => [getComputedStyle(e).direction, getComputedStyle(e).fontFamily, document.fonts.check('16px "Noto Nastaliq Urdu"', 'تلاش')])).toEqual(['rtl', '"Noto Nastaliq Urdu", serif', true]);
  // Every English line has its Urdu line.
  expect(await card.evaluate((e) => [...e.querySelectorAll('.row, .both, th')].filter((r) => !(r.querySelector('[lang=en]') && r.querySelector('[lang=ur]')) && !r.querySelector('.big')).map((r) => r.textContent))).toEqual([]);
  const pdf = await page.pdf({ preferCSSPageSize: true });
  expect((pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length).toBe(1);
  expect(problems).toEqual([]);
});

test('three samples without a network, a tap on the water moves the point, and land is refused', async ({ page }) => {
  const asked = await service(page);
  await open(page);
  await rest(page);
  const place = () => page.locator('#search h2').innerText();
  const seen = new Set([await place()]);
  for (const name of ['Galle', "Cox's Bazar"]) {
    await page.getByRole('button', { name }).click();
    await page.waitForTimeout(500);
    await rest(page);
    seen.add(await place());
    await expect(page.locator('#tag')).toContainText('Practice. Not a rescue service.');
  }
  expect(seen.size).toBe(3);
  expect(asked).toEqual([]);
  // Land first: nothing changes but one line. Then the water: planned again there, with the data of that place.
  const spot = (lat: number, lon: number) => page.evaluate(([lat, lon]) => { const { tool } = (window as unknown as { lastSeen: { tool: { now: { ask: { lat: number; lon: number } }; world: { toScreen(x: number, y: number): { x: number; y: number } } } } }).lastSeen; const a = tool.now.ask; return tool.world.toScreen((lon - a.lon) * 111.32 * Math.cos((a.lat * Math.PI) / 180), (lat - a.lat) * 111.13); }, [lat, lon]);
  const before = page.url();
  const dry = await page.evaluate(() => { const { tool } = (window as unknown as { lastSeen: { tool: { coast: [number, number][][]; world: { toScreen(x: number, y: number): { x: number; y: number } | null } } } }).lastSeen; for (const r of tool.coast) { const [x, y] = [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length]; const q = tool.world.toScreen(x, y); let odd = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > y !== r[j][1] > y && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) odd = !odd; if (odd && q && q.x > innerWidth * 0.45 && q.y > 60 && q.x < innerWidth && q.y < innerHeight - 60) return q; } return null; });
  if (dry) {
    await page.mouse.click(dry.x, dry.y);
    await expect(page.locator('#land')).toHaveText('That is land. Tap the water.');
    expect(page.url()).toBe(before);
  }
  const wet = await spot(20.95, 91.3);
  await page.mouse.click(wet.x, wet.y);
  await page.waitForTimeout(500);
  await rest(page);
  const at = new URLSearchParams(page.url().split('?').at(-1)).get('at')!.split(',').map(Number);
  expect(Math.abs(at[0] - 20.95)).toBeLessThan(0.02);
  expect(Math.abs(at[1] - 91.3)).toBeLessThan(0.02);
  expect(asked.length).toBeGreaterThan(0);
  await expect(page.locator('#tag')).toContainText('Practice. Not a rescue service.');
  // On the map of the form land is refused too.
  await page.locator('[data-go=form]').click();
  await page.waitForTimeout(400);
  await page.mouse.click(1100, 120);
  await expect(page.locator('#ask .warn')).toHaveText('That is land. Tap the water.');
  await expect(page.locator('[name=at]')).toHaveValue('');
  expect(problems).toEqual([]);
});

test('your own search: typed and picked on the map, planned from the data service, kept in the address, searched again', async ({ page }) => {
  const asked = await service(page, ['N']);
  await open(page);
  await rest(page);
  await page.locator('[data-go=form]').click();
  await page.waitForTimeout(500);
  await page.locator('[name=at]').fill('4 6 5 S, 58 37 39 E');
  await page.locator('[data-pick=from]').click();
  await page.mouse.click(900, 420);
  const harbour = await page.locator('[name=from]').inputValue();
  expect(harbour).toMatch(/^\d+° \d\d\.\d′ [NS], \d+° \d\d\.\d′ [EW]$/);
  await page.locator('[name=from]').fill('-4.62, 58.9');
  await page.locator('[name=seen]').fill('2026-12-20T17:00');
  await page.locator('[name=leave]').fill('2026-12-21T06:00');
  await page.locator('[name=litres]').fill('30');
  await page.getByRole('button', { name: 'Make the plan' }).click();
  await expect(page.locator('#ask [role=alert]')).toContainText('This tank is not enough');
  const need = Number((await page.locator('#ask [role=alert]').innerText()).match(/need (\d+) litres/)![1]);
  await page.locator('[name=litres]').fill(String(need + 40));
  await page.getByRole('button', { name: 'Make the plan' }).click();
  await page.waitForTimeout(500);
  await rest(page);
  expect(page.url()).toContain('at=-4.1014,58.6275');
  expect(new URL(asked[0]).searchParams.get('latitude')).toBe('-4.1014,-3.7514,-4.4514,-4.1014,-4.1014');
  await expect(page.locator('#tag')).toHaveText(/^(Model: drift|Calculated: the search)/);
  await expect(page.locator('#search')).toContainText('Near the coast the current data is weak');
  await page.locator('[data-go=nothing]').click();
  await page.locator('#next button').click();
  await page.waitForFunction(() => (window as unknown as Win).lastSeen.tool.done.length === 2);
  await rest(page);
  await expect(page.locator('#search')).toContainText('A second search is not tested at all.');
  expect(problems).toEqual([]);
});

test('no data, no plan: on land, and without a connection', async ({ page }) => {
  await service(page, ['C']);
  const q = '#/search?at=24.9,67.1&seen=2026-12-20T12:00&from=24.84,66.97&leave=2026-12-21T01:00&kmh=15&l=180&lh=8&keep=20&what=skiff&see=2';
  await open(page, q);
  await page.evaluate(() => { for (let i = 0; i < 4; i++) (window as unknown as Win).frame(0.02); });
  await expect(page.locator('#ask [role=alert]')).toContainText('There is no ocean current data for this place and time.');
  await page.unroute(/open-meteo\.com/);
  await service(page, [], true);
  await page.getByRole('button', { name: 'Make the plan' }).click();
  await expect(page.locator('#ask [role=alert]')).toContainText('The ocean data could not be loaded.');
  expect(await page.evaluate(() => (window as unknown as Win).lastSeen.tool.done.length)).toBe(0);
});

for (const [name, viewport] of [['a small laptop', { width: 1366, height: 650 }], ['a phone', { width: 390, height: 844 }]] as const) {
  test(`fits ${name}: plan, form and card`, async ({ page }) => {
    await service(page);
    await page.setViewportSize(viewport);
    await open(page);
    await rest(page);
    const fits = (s: string) => page.locator(s).evaluate((e) => { const r = e.getBoundingClientRect(); return [r.left >= -1, r.right <= innerWidth + 1, r.top >= -1, r.bottom <= innerHeight + 1, e.scrollWidth - e.clientWidth <= 1]; });
    expect(await fits('#search')).toEqual([true, true, true, true, true]);
    const [bar, box] = await page.evaluate(() => ['#call', '#search'].map((s) => document.querySelector(s)!.getBoundingClientRect())) as [DOMRect, DOMRect];
    expect(box.top).toBeGreaterThanOrEqual(bar.bottom - 1);
    await page.locator('[data-go=card]').click();
    expect(await fits('#card')).toEqual([true, true, true, true, true]);
    await page.locator('#card .tools button').nth(1).click();
    await page.locator('[data-go=form]').click();
    await page.evaluate(() => { for (let i = 0; i < 4; i++) (window as unknown as Win).frame(0.02); });
    await page.waitForTimeout(500);
    expect(await fits('#search')).toEqual([true, true, true, true, true]);
    await page.getByRole('button', { name: 'Make the plan' }).scrollIntoViewIfNeeded();
    await expect(page.getByRole('button', { name: 'Make the plan' })).toBeInViewport();
    expect(await page.locator('.label').evaluateAll((l) => l.map((e) => getComputedStyle(e).opacity))).toEqual(await page.locator('.label').evaluateAll((l) => l.map(() => '0')));
    expect(problems).toEqual([]);
  });
}
