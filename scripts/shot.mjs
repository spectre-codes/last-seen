// Takes single frames from lab.html. Usage: node scripts/shot.mjs <outDir> '<json array of shots with "name">' [WxH]
import { chromium } from '@playwright/test';
const [dir, list, size = '1920x1080'] = process.argv.slice(2);
const [width, height] = size.split('x').map(Number);
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=gl-egl', '--ozone-platform=headless', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width, height } });
p.on('console', (m) => { if (m.type() !== 'debug') console.log(m.text().slice(0, 1500)); });
p.on('pageerror', (e) => console.log('ERROR', e.message));
await p.goto('http://localhost:5199/last-seen/lab.html');
await p.waitForFunction(() => document.title === 'ready', null, { timeout: 30000 });
for (const s of JSON.parse(list)) {
  const t = Date.now();
  const note = await p.evaluate((q) => window.shot(q), s);
  await p.screenshot({ path: `${dir}/${s.name}.png` });
  console.log(s.name, note, `${Date.now() - t} ms`);
}
await b.close();
