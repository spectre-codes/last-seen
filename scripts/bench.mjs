// GPU cost per frame of a few lab views at each quality. Usage: node scripts/bench.mjs [WxH]
import { chromium } from '@playwright/test';
const [width, height] = (process.argv[2] ?? '1920x1080').split('x').map(Number);
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=gl-egl', '--ozone-platform=headless', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width, height } });
p.on('pageerror', (e) => console.log('ERROR', e.message));
await p.goto('http://localhost:5199/last-seen/lab.html');
await p.waitForFunction(() => document.title === 'ready');
const views = { boat: { sun: 8, exp: 6, eye: [0.1, 1.4, -1.75], pitch: -9 }, km45: { sun: 8, exp: 6, alt: 45000, pitch: -50 }, km140: { sun: -9, exp: 120, alt: 140000, pitch: -28 } };
for (const q of ['high', 'mid', 'low']) {
  const r = await p.evaluate(([q, views]) => { window.quality(q); return Object.entries(views).map(([k, v]) => `${k} ${window.bench(v).toFixed(1)}`); }, [q, views]);
  console.log(`${width}x${height} ${q}: ${r.join('  ')} ms/frame`);
}
await p.evaluate(() => window.quality('high'));
for (const [k, v] of Object.entries(views)) console.log(k, await p.evaluate((v) => window.parts(v), v));
await b.close();
