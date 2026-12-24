// Plays the page the way a visitor would. ?step hands the clock to the test, so nothing depends on speed.
import { expect, test, type Page } from '@playwright/test';

interface Verdict { found: boolean; closestKm: number; atKm: number }
interface Win {
  frame(dt: number, draw?: boolean): void;
  lastSeen: {
    tale: { phase: string; t: number; path: [number, number][]; mine: Verdict | null; status(): { plannedKm: number; fuelKm: number } };
    world: { toScreen(x: number, y: number): { x: number; y: number } | null; pick(x: number, y: number): [number, number] | null; renderer: unknown; ocean: { spectrum: { hs: number }; update(r: unknown, t: number): void; renderedHs(r: unknown): number } };
    answer: { driftKm: number; missKm: number; truth: [number, number]; app: Verdict; aroundLastSeen: Verdict; plan: [number, number][] };
  };
}
const SHOTS = process.env.SHOTS;
const problems: string[] = [];

async function open(page: Page): Promise<void> {
  problems.length = 0;
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('request', (r) => { const u = new URL(r.url()); if (u.hostname !== 'localhost' && u.protocol.startsWith('http')) problems.push(`outside request: ${u.href}`); });
  await page.routeWebSocket(/.*/, () => {}); // no reloads from the dev server in the middle of a test
  await page.goto('?step&quality=low');
  await page.waitForFunction(() => document.documentElement.dataset.ready === 'yes');
}
/** Runs the clock until a phase has lasted `t` seconds. Only the last frames are drawn. */
async function until(page: Page, phase: string, t = 0): Promise<void> {
  const got = await page.evaluate(([phase, t]) => {
    const w = window as unknown as Win;
    const { tale } = w.lastSeen;
    for (let n = 0; n < 6000 && !(tale.phase === phase && tale.t >= t); n++) w.frame(1 / 30, false);
    for (let n = 0; n < 4; n++) w.frame(0.001);
    return tale.phase;
  }, [phase, t] as const);
  expect(got).toBe(phase);
  await page.waitForTimeout(950);
  await page.evaluate(() => (window as unknown as Win).frame(0.001));
}
const state = (page: Page) => page.evaluate(() => {
  const { tale, answer } = (window as unknown as Win).lastSeen;
  return { phase: tale.phase, path: tale.path, mine: tale.mine, ...tale.status(), answer };
});
const sayText = (page: Page) => page.locator('#say').innerText();
/** Where chart points are on the page right now. */
const at = (page: Page, pts: [number, number][]) => page.evaluate((pts) => pts.map((p) => (window as unknown as Win).lastSeen.world.toScreen(...p)), pts);

test('rendered waves are as high as the forecast says, within 10%', async ({ page }) => {
  await open(page);
  const r = await page.evaluate(() => {
    const { world: w } = (window as unknown as Win).lastSeen;
    return { want: w.ocean.spectrum.hs, got: [0, 37, 91, 160, 240, 333].map((t) => { w.ocean.update(w.renderer, t); return w.ocean.renderedHs(w.renderer); }) };
  });
  console.log(`wave height: wanted ${r.want.toFixed(3)} m, rendered ${r.got.map((g) => g.toFixed(3)).join(', ')} m`);
  expect(r.want).toBeCloseTo(1.88, 2);
  for (const g of r.got) expect(Math.abs(g / r.want - 1)).toBeLessThan(0.1);
});

test('mouse: draw a route to the wrong place, run dry, get the true answer', async ({ page }) => {
  await open(page);
  await until(page, 'opening', 10);
  expect(await sayText(page)).toBe('You have one boat and one tank of diesel.');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await until(page, 'plan', 1.2);
  // Back and forth to the south-west, away from the drift.
  const marks = await at(page, [[0, 0], [-6, -4], [4, -8], [-8, -12], [2, -16]]);
  await page.mouse.move(marks[0]!.x, marks[0]!.y);
  await page.mouse.down();
  for (const m of marks.slice(1)) await page.mouse.move(m!.x, m!.y, { steps: 12 });
  await page.mouse.up();
  await page.evaluate(() => (window as unknown as Win).frame(0.001));
  const s = await state(page);
  expect(s.path[0]).toEqual([0, 0]);
  expect(s.path.at(-1)![0]).toBeCloseTo(2, 0);
  expect(s.path.at(-1)![1]).toBeCloseTo(-16, 0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/draw.png` });
  // Keep scribbling until the tank is spent.
  for (let k = 0; k < 40 && (await state(page)).plannedKm < 119.99; k++) {
    await page.mouse.move(500, 300); await page.mouse.down(); await page.mouse.move(760, 420, { steps: 10 }); await page.mouse.move(500, 300, { steps: 10 }); await page.mouse.up();
  }
  expect((await state(page)).plannedKm).toBeCloseTo(120, 3);
  await until(page, 'end', 1);
  const e = await state(page);
  const c = e.answer;
  expect(e.fuelKm).toBeCloseTo(0, 6);
  expect(e.mine!.found).toBe(false);
  expect(await sayText(page)).toBe(`It drifted ${c.driftKm.toFixed(1)} km. The app was ${c.missKm.toFixed(1)} km off and found it. You did not.`);
  expect(problems).toEqual([]);
});

test('mouse: a route that reaches the buoy wins too, and the page says so', async ({ page }) => {
  await open(page);
  await until(page, 'opening', 10);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await until(page, 'plan', 1.2);
  const [tx, ty] = (await state(page)).answer.truth;
  await page.mouse.move((await at(page, [[0, 0]]))[0]!.x, (await at(page, [[0, 0]]))[0]!.y);
  await page.mouse.down();
  // The view follows the route, so aim again after every short stretch.
  for (let k = 1; k <= 60 && (await state(page)).phase === 'plan'; k++) {
    const f = Math.min(1, k / 24) * 1.01 + Math.max(0, k - 24) * 0.02;
    const [m] = await at(page, [[tx * f, ty * f]]);
    if (m) await page.mouse.move(m.x, m.y, { steps: 3 });
    await page.evaluate(() => { for (let i = 0; i < 24; i++) (window as unknown as Win).frame(1 / 30, i === 23); });
  }
  await page.mouse.up();
  for (let k = 0; k < 40 && (await state(page)).phase === 'plan'; k++) await page.keyboard.press(k % 2 ? 'ArrowUp' : 'ArrowDown');
  await until(page, 'end', 1);
  expect((await state(page)).mine!.found).toBe(true);
  expect(await sayText(page)).toMatch(/found it\. So did you\.$/);
  expect(problems).toEqual([]);
});

test('keyboard only: search, steer, run dry, read the notes, search again', async ({ page }) => {
  await open(page);
  await until(page, 'opening', 10);
  await page.getByRole('button', { name: 'Search', exact: true }).focus();
  await page.keyboard.press('Enter');
  await until(page, 'plan', 1.2);
  for (const k of ['ArrowUp', 'ArrowUp', 'ArrowRight']) await page.keyboard.press(k);
  expect((await state(page)).plannedKm).toBeCloseTo(6, 6);
  for (let i = 0; i < 60; i++) await page.keyboard.press(['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'][Math.floor(i / 5) % 4]);
  expect((await state(page)).plannedKm).toBeCloseTo(120, 3);
  await until(page, 'end', 1);
  await page.getByRole('button', { name: 'What is real here' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#notes')).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/notes.png` });
  await page.keyboard.press('Escape');
  await expect(page.locator('#notes')).toBeHidden();
  await page.getByRole('button', { name: 'Search again' }).click();
  await until(page, 'plan', 1.2);
  const s = await state(page);
  expect(s.plannedKm).toBe(0);
  expect(s.fuelKm).toBe(120);
  expect(problems).toEqual([]);
});

test('skip goes straight to the answer and compares with searching the last seen point', async ({ page }) => {
  await open(page);
  await until(page, 'opening', 2);
  await page.getByRole('button', { name: 'Skip to the answer' }).click();
  await until(page, 'end', 1);
  expect(await sayText(page)).toMatch(/found it\. Searching around the last seen point does not\.$/);
  expect(problems).toEqual([]);
});

test('reduced motion: no flying camera, same answer', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await until(page, 'opening', 10);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await until(page, 'plan', 1.2);
  await page.getByRole('button', { name: 'Search around the last seen point' }).click();
  await until(page, 'end', 1);
  expect(await sayText(page)).toMatch(/You did not\.$/);
  expect(problems).toEqual([]);
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  test('fits a phone, and a finger can draw', async ({ page }) => {
    await open(page);
    const inside = async (): Promise<void> => {
      const bad = await page.evaluate(() => [...document.querySelectorAll('#say, button, .label')].filter((e) => {
        const r = e.getBoundingClientRect();
        const s = getComputedStyle(e);
        return r.width > 0 && s.opacity !== '0' && !e.closest('dialog:not([open])') && (r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1);
      }).map((e) => e.textContent));
      expect(bad).toEqual([]);
    };
    await until(page, 'opening', 10);
    await inside();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/phone1.png` });
    await page.getByRole('button', { name: 'Search', exact: true }).tap();
    await until(page, 'plan', 1.2);
    await inside();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/phone2.png` });
    const cdp = await page.context().newCDPSession(page);
    const pts = (await at(page, [[0, 0], [4, 4], [8, 0], [4, -6]])).map((p) => ({ x: p!.x, y: p!.y }));
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pts[0]] });
    for (const p of pts.slice(1)) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [p] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    expect((await state(page)).plannedKm).toBeGreaterThan(12);
    // The first tap after a stroke must work.
    await page.getByRole('button', { name: 'Skip to the answer' }).tap();
    await until(page, 'end', 1);
    await inside();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/phone3.png` });
    expect(problems).toEqual([]);
  });
});
