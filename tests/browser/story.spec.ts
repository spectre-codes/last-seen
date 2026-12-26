// Plays the page the way a visitor would. ?step hands the clock to the test, so nothing depends on speed.
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

interface Verdict { found: boolean; closestKm: number; atKm: number }
interface Win {
  frame(dt: number, draw?: boolean): void;
  lastSeen: {
    tale: { phase: string; t: number; path: [number, number][]; mine: Verdict | null; search(): void; skip(): void; status(): { plannedKm: number; fuelKm: number; alt: number } };
    world: { toScreen(x: number, y: number): { x: number; y: number } | null; pick(x: number, y: number): [number, number] | null; renderer: unknown; ocean: { spectrum: { hs: number }; update(r: unknown, t: number): void; renderedHs(r: unknown): number } };
    answer: { driftKm: number; missKm: number; legKm: number; truth: [number, number]; predicted: [number, number]; app: Verdict; aroundLastSeen: Verdict; plan: [number, number][] };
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

const FIRST = 'Where it was last seen';
/** From the first shot to the end by the one button there is, then to the visitor's own search. */
async function toPlan(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as Win).lastSeen.tale.skip());
  await until(page, 'end', 6);
  await page.getByRole('button', { name: 'Draw your own search' }).click();
  await until(page, 'plan', 1.2);
}
/** Every pixel of the page as it is drawn right now, words hidden. */
const pixels = async (page: Page) => {
  const png = (await page.screenshot({ style: '#words, #corner, #labels, #num, #tag, #title, #photo { visibility: hidden !important }' })).toString('base64');
  return page.evaluate(async (b64) => {
    const im = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const c = new OffscreenCanvas(im.width, im.height).getContext('2d')!;
    c.drawImage(im, 0, 0);
    (window as unknown as { shot: ImageData }).shot = c.getImageData(0, 0, im.width, im.height);
    return [im.width, im.height] as const;
  }, png);
};
/** The middle and number of warm pixels, and how many of them lie further than `far` px from the middle. */
const warm = (page: Page, far = 70) => page.evaluate((far) => {
  const { shot } = window as unknown as { shot: ImageData };
  const at: [number, number, number][] = [];
  for (let y = 0; y < shot.height; y++) for (let x = 0; x < shot.width; x++) {
    const i = 4 * (y * shot.width + x);
    const [r, b] = [shot.data[i], shot.data[i + 2]];
    if (r > 130 && r > b * 1.25) at.push([x, y, r - b]);
  }
  // The brightest place first, then the middle of what lies round it.
  const sum = at.reduce((s, p) => s + p[2], 0);
  const [cx, cy] = [at.reduce((s, p) => s + p[0] * p[2], 0) / sum, at.reduce((s, p) => s + p[1] * p[2], 0) / sum];
  return { n: at.length, x: cx, y: cy, stray: at.filter(([x, y]) => Math.hypot(x - cx, y - cy) > far).length };
}, far);
const beats = (page: Page) => page.evaluate(() => (window as unknown as { lastSeen: { reveal: { at: Record<string, number> } } }).lastSeen.reveal.at);

test('rendered waves are as high as the wave model says, within 10%', async ({ page }) => {
  await open(page);
  const r = await page.evaluate(() => {
    const { world: w } = (window as unknown as Win).lastSeen;
    return { want: w.ocean.spectrum.hs, got: [0, 37, 91, 160, 240, 333].map((t) => { w.ocean.update(w.renderer, t); return w.ocean.renderedHs(w.renderer); }) };
  });
  console.log(`wave height: wanted ${r.want.toFixed(3)} m, rendered ${r.got.map((g) => g.toFixed(3)).join(', ')} m`);
  expect(r.want).toBeCloseTo(1.44, 2);
  for (const g of r.got) expect(Math.abs(g / r.want - 1)).toBeLessThan(0.1);
});

test('the film: the real distance is not shown before the end, one tag always is, and every picture has something in it', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 360 });
  await open(page);
  await until(page, 'opening', 10);
  await page.getByRole('button', { name: FIRST }).click();
  const c = (await state(page)).answer;
  const seen: { phase: string; text: string; tag: string }[] = [];
  const flat: string[] = [];
  let lowest = 1e9;
  for (let k = 0; k < 200; k++) {
    const s = await page.evaluate(() => {
      const w = window as unknown as Win;
      for (let i = 0; i < 24; i++) w.frame(1 / 48, i > 21);
      const { tale } = w.lastSeen;
      return { phase: tale.phase, t: tale.t, alt: tale.status().alt, text: ['#num', '#say', '#labels'].map((q) => document.querySelector<HTMLElement>(q)!.innerText).join(' '), tag: document.querySelector<HTMLElement>('#tag')!.innerText };
    });
    seen.push(s);
    expect(Number.isFinite(s.alt)).toBe(true);
    lowest = Math.min(lowest, s.alt);
    await pixels(page);
    // How much the picture varies: an empty blue second would be close to 0.
    const spread = await page.evaluate(() => {
      const { shot: { data } } = window as unknown as { shot: ImageData };
      let [n, a, b] = [0, 0, 0];
      for (let i = 0; i < data.length; i += 16) { const l = 0.21 * data[i] + 0.72 * data[i + 1] + 0.07 * data[i + 2]; n++; a += l; b += l * l; }
      return Math.sqrt(b / n - (a / n) ** 2);
    });
    if (spread < 2.5) flat.push(`${s.phase} ${s.t.toFixed(1)}: ${spread.toFixed(1)}`);
    if (s.phase === 'end' && s.t > 6) break;
  }
  const real = c.driftKm.toFixed(1);
  const first = seen.findIndex((s) => s.text.includes(real));
  console.log(`${seen.length} moments; the real ${real} km first shows in "${seen[first]?.phase}"; lowest camera ${lowest.toFixed(2)} m; flat pictures: ${flat.join(', ') || 'none'}`);
  expect(seen.at(-1)!.phase).toBe('end');
  expect(seen[first].phase).toBe('dive');
  expect(seen.some((s) => s.phase === 'above' && s.text.includes(`The model says ${c.legKm.toFixed(0)} km.`))).toBe(true);
  for (const s of seen) expect(s.tag).toMatch(/^(Real data|Model|Calculated|Drawn): /);
  expect(flat).toEqual([]);
  expect(problems).toEqual([]);
});

test('match cut: the lamp stays in its place while the world round it changes', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await open(page);
  await page.evaluate(() => { const { tale } = (window as unknown as Win).lastSeen; for (let n = 0; n < 600 && tale.phase === 'opening'; n++) { (window as unknown as Win).frame(1 / 30, false); if (tale.t > 9.5) tale.search(); } });
  await until(page, 'lost', 14.9);
  // The brightest warm place: in the whole picture first, then within 40 px of where it was. If it moved away, that is at the edge.
  const lamp = async (near?: { x: number; y: number }) => { await pixels(page); return page.evaluate((near) => {
    const { shot } = window as unknown as { shot: ImageData };
    const lit = (x: number, y: number): number => { const i = 4 * (y * shot.width + x); return shot.data[i] > shot.data[i + 2] * 1.08 ? shot.data[i] + shot.data[i + 1] : 0; };
    const [x0, x1, y0, y1] = near ? [near.x - 40, near.x + 40, near.y - 40, near.y + 40].map(Math.round) : [0, shot.width, 0, shot.height];
    // The brightest patch of 9 by 9 pixels, not the brightest pixel: a star is a point.
    let [most, bx, by] = [0, 0, 0];
    for (let y = y0; y < y1; y += 3) for (let x = x0; x < x1; x += 3) { let k = 0; for (let v = -4; v < 5; v++) for (let u = -4; u < 5; u++) k += lit(x + u, y + v) || 0; if (k > most) [most, bx, by] = [k, x, y]; }
    let [n, sx, sy] = [0, 0, 0];
    for (let v = -7; v < 8; v++) for (let u = -7; u < 8; u++) { const k = (lit(bx + u, by + v) || 0) ** 3; n += k; sx += (bx + u) * k; sy += (by + v) * k; }
    return { x: sx / n, y: sy / n, most: most / 81 };
  }, near); };
  const a = await lamp();
  const moved: number[] = [];
  for (const t of [0.4, 0.9, 1.4, 1.9]) { await until(page, 'above', t); const b = await lamp(a); expect(b.most).toBeGreaterThan(60); moved.push(Math.hypot(b.x - a.x, b.y - a.y)); }
  const w = page.viewportSize()!.width;
  console.log(`the lamp moves ${moved.map((m) => m.toFixed(1)).join(', ')} px of ${w} during the change`);
  // The boat still rocks on its waves during the change, and the lamp with it: under 1% of the width.
  for (const m of moved) expect(m).toBeLessThan(0.01 * w);
});

test('no hidden jump: the camera moves on smoothly into the match cut and out of the dive', async ({ page }) => {
  await open(page);
  const r = await page.evaluate(() => {
    const w = window as unknown as Win & { lastSeen: { tale: { cam: { alt: number; pitch: number; heading: number } }; world: { camera: { position: { y: number } } } } };
    const { tale } = w.lastSeen;
    const low = tale as unknown as { camWater: number };
    const at: Record<string, number[]> = { above: [], end: [] };
    let [last, before] = [0, ''];
    for (let n = 0; n < 6000 && !(tale.phase === 'end' && tale.t > 1); n++) {
      if (tale.phase === 'opening' && tale.t > 9.5) tale.search();
      w.frame(1 / 30, false);
      if (tale.phase !== before && at[tale.phase]) at[tale.phase].push(Math.abs(low.camWater - last));
      before = tale.phase; last = low.camWater;
    }
    return at;
  });
  console.log(`height of the camera's water from one frame to the next: into the match cut ${r.above[0].toFixed(3)} m, into the last shot ${r.end[0].toFixed(3)} m`);
  expect(r.above[0]).toBeLessThan(0.05);
  expect(r.end[0]).toBeLessThan(0.05);
});

test('the glow: from the runs, inside the frame, 55 to 70% of its width, never white, and no other warm light', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await open(page);
  const { glow, ask } = await beats(page);
  // Where the runs themselves are thickest, counted here in 6 km squares and weighted the way the picture weights them.
  const runs = await page.evaluate(async () => {
    const { cloud, world } = (window as unknown as { lastSeen: { cloud: unknown; world: { renderer: unknown } } }).lastSeen;
    const sim = await import(/* @vite-ignore */ '/last-seen/src/gpu/cloudSim.ts' as string);
    const xy: Float32Array = sim.readCloudLayer(world.renderer, cloud, 24);
    const cells = new Map<string, number>();
    for (let i = 0; i < xy.length; i += 2) { const k = `${Math.round(xy[i] / 6)},${Math.round(xy[i + 1] / 6)}`; cells.set(k, (cells.get(k) ?? 0) + 1); }
    let [x, y, w] = [0, 0, 0];
    for (const [k, c] of cells) { const [a, b] = k.split(',').map((v) => 6 * +v); const q = c ** 1.35; x += a * q; y += b * q; w += q; }
    return [x / w, y / w] as const;
  });
  await page.evaluate(() => { const { tale } = (window as unknown as Win).lastSeen; for (let n = 0; n < 600 && tale.phase === 'opening'; n++) { (window as unknown as Win).frame(1 / 30, false); if (tale.t > 9.5) tale.search(); } });
  // Until the page asks where you would look: from then on it is single lights (last_shots.spec.ts).
  for (const t of [glow + 0.3, (glow + ask) / 2, ask - 0.6]) {
    await until(page, 'above', t);
    await pixels(page);
    const w = await warm(page);
    const r = await page.evaluate(() => {
      const { shot } = window as unknown as { shot: ImageData };
      const { world } = (window as unknown as Win).lastSeen;
      let [n, x0, x1, y0, y1, kx, ky, kw, top] = [0, 1e9, 0, 1e9, 0, 0, 0, 0, 0];
      const col = new Float64Array(shot.width);
      // Glow is what stands out from the dark sea by more than a tenth of the way to its brightest place.
      const teal: number[] = [];
      for (let i = 0; i < shot.data.length; i += 16) teal.push(shot.data[i + 1] - shot.data[i]);
      teal.sort((a, b) => a - b);
      const from = teal[teal.length >> 1] + 0.1 * (teal[Math.floor(teal.length * 0.999)] - teal[teal.length >> 1]);
      for (let y = 0; y < shot.height; y += 2) for (let x = 0; x < shot.width; x += 2) {
        const i = 4 * (y * shot.width + x);
        const [r, g, b] = [shot.data[i], shot.data[i + 1], shot.data[i + 2]];
        top = Math.max(top, Math.min(r, g, b));
        if (g - r < from || g < 0.85 * b) continue;    // teal: the glow is the only thing with this colour
        n++; col[x]++; y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        // Every pixel counts with its brightness and with the sea it covers: a far one covers more.
        const at = (dx: number, dy: number) => world.pick(((x + dx) / shot.width) * 2 - 1, 1 - ((y + dy) / shot.height) * 2);
        const [p, q, u] = [at(0, 0), at(1, 0), at(0, 1)];
        if (p && q && u) { const k = (g - r) * Math.abs((q[0] - p[0]) * (u[1] - p[1]) - (q[1] - p[1]) * (u[0] - p[0])); kx += p[0] * k; ky += p[1] * k; kw += k; }
      }
      col.forEach((c, x) => { if (c > 3) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); } });
      return { n, x0, x1, y0, y1, wide: (x1 - x0) / shot.width, at: [kx / kw, ky / kw], top, w: shot.width, h: shot.height };
    });
    const off = Math.hypot(r.at[0] - runs[0], r.at[1] - runs[1]);
    console.log(`${t.toFixed(1)} s: glow ${(100 * r.wide).toFixed(0)}% of the width, its middle ${off.toFixed(1)} km from the middle of the runs; palest pixel ${r.top}; ${w.n} warm pixels, ${w.stray} away from the lamp`);
    expect(r.wide).toBeGreaterThan(0.55);
    expect(r.wide).toBeLessThan(0.70);
    expect(r.x0).toBeGreaterThan(0.03 * r.w);
    expect(r.x1).toBeLessThan(0.97 * r.w);
    expect(off).toBeLessThan(6);
    expect(w.stray).toBe(0);
  }
  expect(problems).toEqual([]);
});

test('"It was here": the warm light is painted at the real position', async ({ page }) => {
  await open(page);
  const { marker } = await beats(page);
  await page.evaluate(() => { const { tale } = (window as unknown as Win).lastSeen; for (let n = 0; n < 600 && tale.phase === 'opening'; n++) { (window as unknown as Win).frame(1 / 30, false); if (tale.t > 9.5) tale.search(); } });
  await until(page, 'above', marker + 1.2);
  await pixels(page);
  const w = await warm(page, 60);
  const { answer } = await state(page);
  const km = await page.evaluate(({ x, y }) => (window as unknown as Win).lastSeen.world.pick(((x + 0.5) / innerWidth) * 2 - 1, 1 - ((y + 0.5) / innerHeight) * 2)!, w);
  const off = Math.hypot(km[0] - answer.truth[0], km[1] - answer.truth[1]);
  console.log(`warm light: ${w.n} pixels, ${off.toFixed(2)} km from the real position, which lies ${Math.hypot(...answer.truth).toFixed(1)} km from the start`);
  expect(w.n).toBeGreaterThan(8);
  expect(off).toBeLessThan(0.02 * answer.driftKm);
  // One is measured on the round Earth, the other on the flat chart: at most 0.2% apart.
  expect(Math.abs(Math.hypot(...answer.truth) / answer.driftKm - 1)).toBeLessThan(0.002);
});

test('mouse: draw a route to the wrong place, run dry, get the true answer', async ({ page }) => {
  await open(page);
  await toPlan(page);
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
  await until(page, 'end', 6);
  const e = await state(page);
  const c = e.answer;
  expect(e.fuelKm).toBeCloseTo(0, 6);
  expect(e.mine!.found).toBe(false);
  expect(await sayText(page)).toContain(`It drifted ${c.driftKm.toFixed(1)} km. The app was ${c.missKm.toFixed(1)} km off and found it. You did not.`);
  expect(problems).toEqual([]);
});

test('mouse: a route that reaches the buoy wins too, and the page says so', async ({ page }) => {
  await open(page);
  await toPlan(page);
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
  await until(page, 'end', 6);
  expect((await state(page)).mine!.found).toBe(true);
  expect(await sayText(page)).toMatch(/found it\. You found it too\./);
  expect(problems).toEqual([]);
});

test('skip goes straight to the answer and compares with searching the last seen point', async ({ page }) => {
  await open(page);
  await until(page, 'opening', 10);
  // One button on the first screen, and nothing beside it.
  expect(await page.locator('button').evaluateAll((e) => e.filter((b) => b.checkVisibility({ visibilityProperty: true })).map((b) => b.textContent))).toEqual(['Search where it was last seen']);
  // Under it one line about the big test, which leads to the proof.
  const big = JSON.parse(readFileSync('data/big-test-2022/result.json', 'utf8')) as { cases: number; app: { percent: number }; last_seen: { percent: number } };
  await expect(page.locator('#checked a')).toHaveText(`Checked on ${big.cases.toLocaleString('en-US')} real drifts from 2022. Found ${big.app.percent.toFixed(1)}%. Searching where it was last seen: ${big.last_seen.percent.toFixed(1)}%.`);
  await expect(page.locator('#checked a')).toHaveAttribute('href', '#/proof');
  await page.getByRole('button', { name: FIRST }).click();
  await until(page, 'rise', 1);
  await page.getByRole('button', { name: 'Skip to the answer' }).click();
  await until(page, 'end', 6);
  expect(await sayText(page)).toMatch(/found it\. A search where it was last seen would have missed it\./);
  expect(problems).toEqual([]);
});

test('reduced motion: no flying camera, same answer', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await until(page, 'opening', 10);
  await page.getByRole('button', { name: FIRST }).click();
  await until(page, 'end', 6);
  expect(await sayText(page)).toMatch(/found it\. A search where it was last seen would have missed it\./);
  expect(problems).toEqual([]);
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  test('fits a phone, and a finger can draw', async ({ page }) => {
    await open(page);
    const inside = async (): Promise<void> => {
      const bad = await page.evaluate(() => [...document.querySelectorAll('#say, #num, #tag, #title, #photo, button, .label')].filter((e) => {
        const r = e.getBoundingClientRect();
        const s = getComputedStyle(e);
        return r.width > 0 && s.opacity !== '0' && !e.closest('dialog:not([open])') && (r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1);
      }).map((e) => e.textContent));
      expect(bad).toEqual([]);
    };
    await until(page, 'opening', 10);
    await inside();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/phone1.png` });
    await page.getByRole('button', { name: FIRST }).tap();
    for (const [ph, t] of [['run', 3], ['lost', 5], ['lost', 11], ['above', 9], ['above', 18], ['dive', 2], ['end', 2.5]] as const) {
      await until(page, ph, t);
      await inside();
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/phone-${ph}-${t}.png` });
    }
    await until(page, 'end', 6);
    await inside();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/phone2.png` });
    await page.getByRole('button', { name: 'Draw your own search' }).tap();
    await until(page, 'plan', 1.2);
    const cdp = await page.context().newCDPSession(page);
    const pts = (await at(page, [[0, 0], [4, 4], [8, 0], [4, -6]])).map((p) => ({ x: p!.x, y: p!.y }));
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pts[0]] });
    for (const p of pts.slice(1)) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [p] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    expect((await state(page)).plannedKm).toBeGreaterThan(12);
    // The first tap after a stroke must work.
    await page.getByRole('button', { name: 'Skip to the answer' }).tap();
    await until(page, 'end', 6);
    await inside();
    expect(problems).toEqual([]);
  });
});
