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

/** Every pixel of the page as it is drawn right now, words hidden. */
const pixels = async (page: Page) => {
  const png = (await page.screenshot({ style: '#say, #acts, #corner, #labels { visibility: hidden !important }' })).toString('base64');
  return page.evaluate(async (b64) => {
    const im = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const c = new OffscreenCanvas(im.width, im.height).getContext('2d')!;
    c.drawImage(im, 0, 0);
    (window as unknown as { shot: ImageData }).shot = c.getImageData(0, 0, im.width, im.height);
    return [im.width, im.height] as const;
  }, png);
};
const beats = (page: Page) => page.evaluate(() => (window as unknown as { lastSeen: { reveal: { at: Record<string, number> } } }).lastSeen.reveal.at);

test('the sky never blanks for a single frame on the way up', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 360 });
  await open(page);
  const r = await page.evaluate(() => {
    const w = window as unknown as Win & { lastSeen: { tale: { search(): void } } };
    const { tale } = w.lastSeen;
    const world = w.lastSeen.world as unknown as { clouds: { raw: { width: number; height: number } }; renderer: { readRenderTargetPixels(rt: unknown, x: number, y: number, w: number, h: number, out: Uint16Array): void } };
    while (tale.phase === 'opening') { w.frame(1 / 30, false); if (tale.t > 11) tale.search(); }
    // One value over the whole cloud picture means that nothing was drawn. Steps are uneven on purpose: it depended on the exact height.
    const flat: boolean[] = [];
    for (let i = 0; i < 700 && tale.phase === 'rise' && tale.t < 6.3; i++) {
      w.frame(0.0083 + 0.0011 * (i % 5));
      const { raw } = world.clouds;
      const seen = new Set<string>();
      for (let q = 0; q < 8; q++) { const px = new Uint16Array(4); world.renderer.readRenderTargetPixels(raw, Math.floor((raw.width * (q % 4 + 0.5)) / 4), Math.floor(raw.height * (q < 4 ? 0.8 : 0.92)), 1, 1, px); seen.add(px.join()); }
      flat.push(seen.size === 1);
    }
    return { frames: flat.length, blank: flat.filter(Boolean).length };
  });
  console.log(`${r.frames} frames drawn on the way up, ${r.blank} with a blank sky`);
  expect(r.frames).toBeGreaterThan(500);
  expect(r.blank).toBe(0);
});

/** Searches round the last seen point, up to the climb. */
async function toClimb(page: Page): Promise<void> {
  await until(page, 'opening', 10);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await until(page, 'plan', 1.2);
  await page.getByRole('button', { name: 'Search around the last seen point' }).click();
  await until(page, 'climb', 0.1);
}

test('distances on the screen are the distances in the data', async ({ page }) => {
  await open(page);
  const { marker, real } = await beats(page);
  await toClimb(page);
  await until(page, 'climb', (marker + real) / 2 + 0.3);
  // The scale bar, from its corners on the page back to the sea.
  const bar = await page.evaluate(() => {
    const e = document.querySelector<HTMLElement>('#scale')!;
    const { world } = (window as unknown as Win).lastSeen;
    const m = new DOMMatrix(getComputedStyle(e).transform);
    const ends = [0, e.offsetWidth].map((x) => { const p = m.transformPoint(new DOMPoint(x, 0)); return world.pick((p.x / innerWidth) * 2 - 1, 1 - (p.y / innerHeight) * 2)!; });
    return { says: parseFloat(e.innerText), off: e.classList.contains('off'), is: Math.hypot(ends[1][0] - ends[0][0], ends[1][1] - ends[0][1]) };
  });
  console.log(`scale bar says ${bar.says} km, measures ${bar.is.toFixed(2)} km`);
  expect(bar.off).toBe(false);
  expect(Math.abs(bar.is / bar.says - 1)).toBeLessThan(0.02);
  // The two orange lights as they are really painted: where last seen, and where it was.
  await pixels(page);
  const { answer } = await state(page);
  const seen = await page.evaluate((truth) => {
    const { shot } = window as unknown as { shot: ImageData };
    const { world } = (window as unknown as Win).lastSeen;
    return [[0, 0], truth].map(([x, y]) => {
      const near = world.toScreen(x, y)!;
      let [n, sx, sy] = [0, 0, 0];
      for (let py = Math.round(near.y) - 60; py < near.y + 60; py++) for (let px = Math.round(near.x) - 60; px < near.x + 60; px++) {
        const i = 4 * (py * shot.width + px);
        const [r, g, b] = [shot.data[i], shot.data[i + 1], shot.data[i + 2]];
        if (r > 190 && r > g * 1.25 && r > b * 1.7) { n++; sx += px + 0.5; sy += py + 0.5; }
      }
      return { n, km: world.pick((sx / n / innerWidth) * 2 - 1, 1 - (sy / n / innerHeight) * 2)! };
    });
  }, answer.truth);
  const drawn = Math.hypot(seen[1].km[0] - seen[0].km[0], seen[1].km[1] - seen[0].km[1]);
  console.log(`orange lights: ${seen.map((s) => s.n).join(' and ')} pixels, ${drawn.toFixed(1)} km apart; the data says ${answer.driftKm.toFixed(1)} km`);
  for (const s of seen) expect(s.n).toBeGreaterThan(8);
  expect(Math.abs(drawn / answer.driftKm - 1)).toBeLessThan(0.02);
  expect(problems).toEqual([]);
});

test('the runs lie on the water as a dim mist and never burn to white', async ({ page }) => {
  await open(page);
  const { all, grown, line } = await beats(page);
  await toClimb(page);
  for (const t of [all + 0.4, all + 2, (all + grown) / 2, (grown + line) / 2]) {
    await until(page, 'climb', t);
    await pixels(page);
    const r = await page.evaluate(() => {
      const { shot } = window as unknown as { shot: ImageData };
      const { world, region } = (window as unknown as Win & { lastSeen: { region: { outline: [number, number][] } } }).lastSeen;
      const lead = world.toScreen(...(window as unknown as Win).lastSeen.answer.plan[0])!;
      const path = new Path2D();
      region.outline.forEach((p, i) => { const s = world.toScreen(...p); if (s) path[i ? 'lineTo' : 'moveTo'](s.x, s.y); });
      const c = new OffscreenCanvas(shot.width, shot.height).getContext('2d')!;
      let [n, white, top] = [0, 0, 0];
      for (let y = 0; y < shot.height; y += 2) for (let x = 0; x < shot.width; x += 2) {
        if (Math.hypot(x - lead.x, y - lead.y) < 25 || !c.isPointInPath(path, x, y)) continue;
        const i = 4 * (y * shot.width + x);
        const least = Math.min(shot.data[i], shot.data[i + 1], shot.data[i + 2]);
        n++; if (least > 200) white++; if (least > top) top = least;
      }
      return { n, white, top };
    });
    console.log(`${(t - all).toFixed(1)} s after the rest appear: ${r.n} points inside the line, ${r.white} near white, palest ${r.top} of 255`);
    expect(r.n).toBeGreaterThan(2000);
    expect(r.white / r.n).toBeLessThan(0.002);   // only the leading light itself may be pale
  }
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
