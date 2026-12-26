// What the visitor sees first and last, in all three films and at two sizes: the can, the lights, the buoy, and the words beside them.
import { expect, test, type Page } from '@playwright/test';

interface V3 { x: number; y: number; z: number; applyMatrix4(m: unknown): V3; project(c: unknown): V3 }
interface Target { texture: unknown }
interface Win {
  frame(dt: number, draw?: boolean): void;
  lastSeen: {
    tale: { phase: string; t: number; time: number; cam: { x: number; y: number }; search(): void; status(): { lights: number | null } };
    reveal: { at: Record<string, number> };
    world: { renderer: unknown; camera: { position: { constructor: new (x: number, y: number, z: number) => V3 } }; boat: { x: number; y: number; place(v: V3): unknown }; place(x: number, y: number): V3; buoy: { x: number; y: number }; ocean: { heightAt(x: number, z: number, t: number): number }; toScreen(x: number, y: number): { x: number; y: number } | null };
    specks: { u: Record<string, { value: Target }>; count(r: unknown, c: unknown): Promise<number> };
    tool: { none: { constructor: new (d: Uint8Array, w: number, h: number) => { needsUpdate: boolean } } };
    cloud: unknown;
  };
}
type Box = [name: string, left: number, top: number, right: number, bottom: number];
const FILMS = ['', '#/pacific', '#/atlantic'];
const SIZES = [[1366, 650], [390, 844]] as const;

async function open(page: Page, query = '', hash = ''): Promise<void> {
  await page.routeWebSocket(/.*/, () => {});
  await page.goto(`?step&quality=low${query}${hash}`);
  await page.waitForFunction(() => document.documentElement.dataset.ready === 'yes');
}
const until = (page: Page, phase: string, t: number) => page.evaluate(([phase, t]) => {
  const w = window as unknown as Win;
  const { tale } = w.lastSeen;
  if (phase !== 'opening') tale.search();
  for (let n = 0; n < 9000 && !(tale.phase === phase && tale.t >= t); n++) w.frame(1 / 30, false);
  for (let n = 0; n < 3; n++) w.frame(0.001);
}, [phase, t] as const);
/** The boxes of all words on the page. */
const words = (page: Page): Promise<Box[]> => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('#title, #tag, #say, #acts button, #checked a, #corner button')].filter((e) => e.innerText.trim() && e.checkVisibility({ opacityProperty: true, visibilityProperty: true })).map((e): [string, number, number, number, number] => {
  const r = document.createRange();
  r.selectNodeContents(e);
  const b = (e.matches('#acts button') ? e : r).getBoundingClientRect();
  return [e.innerText.slice(0, 24), b.left, b.top, b.right, b.bottom];
}));

for (const [width, height] of SIZES) {
  test(`first screen at ${width}x${height}: "A boat is missing" from the start, then the whole can, the bow and the horizon`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    for (const t of [0.6, 2, 6.2, 8, 11]) {
      await until(page, 'opening', t);
      await expect(page.locator('#say')).toContainText('A boat is missing.');
    }
    await page.waitForTimeout(500);
    const r = await page.evaluate(() => {
      const { world } = (window as unknown as Win).lastSeen;
      const V = world.camera.position.constructor;
      const boat = world.boat.place(world.place(world.boat.x, world.boat.y));
      const on = (x: number, y: number, z: number) => { const p = new V(x, y, z).applyMatrix4(boat).project(world.camera); return [(p.x + 1) / 2 * innerWidth, (1 - p.y) / 2 * innerHeight] as const; };
      const can = [-0.40, -0.07].flatMap((x) => [0.353, 0.80].flatMap((y) => [0.532, 0.708].map((z) => on(x, y, z))));
      const far = new V(0, 1, 60_000).applyMatrix4(boat).project(world.camera);
      return { can: [Math.min(...can.map((p) => p[0])), Math.min(...can.map((p) => p[1])), Math.max(...can.map((p) => p[0])), Math.max(...can.map((p) => p[1]))], bow: on(0, 1.1, 3.8), level: (1 - far.y) / 2 };
    });
    console.log(`the can takes ${((100 * (r.can[3] - r.can[1])) / height).toFixed(0)}% of the height; the horizon lies at ${(100 * r.level).toFixed(0)}% from the top`);
    expect(r.can[0]).toBeGreaterThan(0);
    expect(r.can[1]).toBeGreaterThan(0);
    expect(r.can[2]).toBeLessThan(width);
    expect(r.can[3] - r.can[1]).toBeLessThan(0.35 * height);
    expect(r.bow[0]).toBeGreaterThan(0);
    expect(r.bow[0]).toBeLessThan(width);
    expect(r.bow[1]).toBeGreaterThan(0);
    expect(r.level).toBeGreaterThan(0.2);
    expect(r.level).toBeLessThan(0.6);
    for (const [name, x0, y0, x1, y1] of await words(page)) expect([name, Math.min(x1, r.can[2]) > Math.max(x0, r.can[0]) && Math.min(y1, r.can[3]) > Math.max(y0, r.can[1])]).toEqual([name, false]);
  });

  for (const hash of FILMS) test(`end of ${hash || 'the first film'} at ${width}x${height}: two buttons, quiet links, and nothing over the buoy`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, '', hash);
    await until(page, 'end', 6);
    await page.waitForTimeout(700);
    expect(await page.locator('#acts > button').allInnerTexts()).toEqual(['One buoy proves nothing. See all 173.', 'Another real buoy. Can you beat the app?']);
    await expect(page.locator('#acts .more button')).toHaveCount(3);
    const boxes = await words(page);
    // 24 seconds of waves. The part of the ball that shows is what lies above the water.
    const hit = await page.evaluate((boxes) => {
      const w = window as unknown as Win;
      const { tale, world } = w.lastSeen;
      const V = world.camera.position.constructor;
      const bad = new Set<string>();
      for (let k = 0; k < 60; k++) {
        for (let i = 0; i < 4; i++) w.frame(0.1, i === 3);
        const [x, z] = [(world.buoy.x - tale.cam.x) * 1000, -(world.buoy.y - tale.cam.y) * 1000];
        const h = world.ocean.heightAt(world.buoy.x * 1000, -world.buoy.y * 1000, tale.time);
        const on = (dx: number, y: number) => { const l = Math.hypot(x, z); const p = new V(x - (z / l) * dx, y, z + (x / l) * dx).project(world.camera); return [(p.x + 1) / 2 * innerWidth, (1 - p.y) / 2 * innerHeight] as const; };
        const p = [on(-0.18, h), on(0.18, h), on(0, h + 0.19), on(0, h - 0.05)];
        const b = [Math.min(...p.map((q) => q[0])), Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[0])), Math.max(...p.map((q) => q[1]))];
        if (b[0] < 0 || b[1] < 0 || b[2] > innerWidth || b[3] > innerHeight) bad.add('edge of the picture');
        for (const [name, x0, y0, x1, y1] of boxes) if (Math.min(x1, b[2]) > Math.max(x0, b[0]) && Math.min(y1, b[3]) > Math.max(y0, b[1])) bad.add(name);
      }
      return [...bad];
    }, boxes);
    expect(hit).toEqual([]);
  });
}

for (const hash of FILMS) test(`the lights in ${hash || 'the first film'}: one for each run in the picture, and the label has their real number`, async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 650 });
  await open(page, '', hash);
  const at = await page.evaluate(() => (window as unknown as Win).lastSeen.reveal.at);
  for (const [shot, t] of [['ask', at.ask + 1.4], ['here', at.marker + 1.7]] as const) {
    await until(page, 'above', t);
    await page.waitForFunction(() => { const w = window as unknown as Win; w.frame(0.0001); return w.lastSeen.tale.status().lights !== null; });
    await page.evaluate(() => (window as unknown as Win).frame(0.0001));
    const r = await page.evaluate(async () => {
      const { world, specks, cloud, tool, tale } = (window as unknown as Win).lastSeen;
      const drawn = await specks.count(world.renderer, world.camera);
      // Without clouds and searched water every run inside the picture is drawn: the same number as the positions themselves give.
      const [cl, seen] = [specks.u.uCl.value, specks.u.uSearched.value];
      const clear = new tool.none.constructor(new Uint8Array([0, 0, 0, 255]), 1, 1);
      clear.needsUpdate = true;
      Object.assign(specks.u.uCl, { value: clear });
      Object.assign(specks.u.uSearched, { value: tool.none });
      const all = await specks.count(world.renderer, world.camera);
      Object.assign(specks.u.uCl, { value: cl });
      Object.assign(specks.u.uSearched, { value: seen });
      const sim = await import(/* @vite-ignore */ '/last-seen/src/gpu/cloudSim.ts' as string);
      const xy: Float32Array = sim.readCloudLayer(world.renderer, cloud, 24);
      let inside = 0;
      for (let i = 0; i < xy.length; i += 2) { const p = world.toScreen(xy[i], xy[i + 1]); if (p && p.x >= 0 && p.y >= 0 && p.x <= innerWidth && p.y <= innerHeight) inside++; }
      return { drawn, all, inside, runs: xy.length / 2, lights: tale.status().lights!, tag: document.querySelector<HTMLElement>('#tag')!.innerText };
    });
    console.log(`${hash || '#/'} ${shot}: ${r.drawn} lights drawn; ${r.all} without clouds and searched water; ${r.inside} runs lie in the picture; label: ${r.tag.replace('\n', ' / ')}`);
    expect(r.runs).toBe(100_000);
    expect(Math.abs(r.all - r.inside)).toBeLessThan(0.005 * r.inside + 5);
    expect(r.drawn).toBeLessThan(r.all);
    expect(r.drawn).toBeGreaterThan(5_000);
    expect(Math.abs(r.lights - r.drawn)).toBeLessThan(0.02 * r.drawn);
    const n = r.lights.toLocaleString('en-US');
    if (shot === 'here') expect(r.tag).toMatch(new RegExp(`^Real data: NOAA buoy \\d+, its place and drift\nModel: ${n} of 100,000 runs in view, one small light each$`));
    else expect(r.tag).toBe(`Model: drift, 100,000 runs on ocean current data\nAbout ${(Math.round(r.lights / 1000) * 1000).toLocaleString('en-US')} in view, one small light each`);
  }
});

for (const plain of ['', '&plain=none']) test(`search tool${plain && ' without 3D'}: all of the glow before the route, then a name for what is left`, async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 650 });
  await open(page, plain, '#/search');
  type Tool = { t: number; fullAt: number; count: Float32Array; counted: { x: number; y: number; half: number }; now: { plan: { start: [number, number] } }; world: { toScreen(x: number, y: number): { x: number; y: number } | null }; ways: { pattern: [number, number][] } };
  await page.waitForFunction(() => !!(window as unknown as { lastSeen: { tool: Tool } }).lastSeen.tool.now);
  const go = (rest: boolean) => page.evaluate((rest) => {
    const w = window as unknown as Win & { lastSeen: { tool: Tool } };
    const { tool } = w.lastSeen;
    const to = rest ? 60 : tool.fullAt;
    while (tool.t < to) w.frame(1 / 30, to - tool.t < 0.1);
    w.frame(0.001);
    const n = Math.sqrt(tool.count.length);
    const [x, y] = tool.now.plan.start;
    const at = (v: number, m: number) => Math.floor((((v - m) / tool.counted.half) * 0.5 + 0.5) * n);
    return { start: tool.count[at(y, tool.counted.y) * n + at(x, tool.counted.x)], top: Math.max(...tool.count) };
  }, rest);
  const label = page.locator('.label', { hasText: 'Where it could still be if this search finds nothing' });
  const full = await go(false);
  await expect(page.locator('#say')).toHaveText('This is where it may be when you get there.');
  expect(await label.evaluate((e) => e.style.opacity)).toBe('0');
  const left = await go(true);
  console.log(`count at "Start here": ${full.start.toFixed(2)} before the route, ${left.start.toFixed(2)} after the search; fullest place ${full.top.toFixed(2)} and ${left.top.toFixed(2)}`);
  expect(full.top).toBeCloseTo(1, 6);
  expect(full.start).toBeGreaterThan(0.9);
  expect(left.start).toBeLessThan(0.35);
  expect(left.top).toBeLessThan(0.95);
  await page.waitForTimeout(700);
  await expect(label).toHaveCSS('opacity', '1');
  const clash = await label.evaluate((e) => {
    const { tool } = (window as unknown as { lastSeen: { tool: Tool } }).lastSeen;
    const a = e.getBoundingClientRect();
    const over = [...document.querySelectorAll<HTMLElement>('#search, #tag, #call, #corner, .label')].filter((o) => { if (o === e || o.style.opacity === '0') return false; const b = o.getBoundingClientRect(); return b.width > 0 && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom; }).map((o) => o.id || o.textContent);
    const line = tool.ways.pattern.some((p) => { const q = tool.world.toScreen(...p); return q && q.x > a.left && q.x < a.right && q.y > a.top && q.y < a.bottom; });
    return { over, line, inside: a.left >= 0 && a.right <= innerWidth && a.top >= 0 && a.bottom <= innerHeight };
  });
  expect(clash).toEqual({ over: [], line: false, inside: true });
});
