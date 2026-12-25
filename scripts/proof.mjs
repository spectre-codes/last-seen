// Pictures of the proof scene at given seconds. Usage: node scripts/proof.mjs <outDir> <WxH> "2,8,15"
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
const [out, size = '1920x1080', marks = '3,7,9.8,14,18,22,26,29,33,37,43'] = process.argv.slice(2);
const [width, height] = size.split('x').map(Number);
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=gl-egl', '--ozone-platform=headless', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width, height } });
p.on('pageerror', (e) => console.log('ERROR', e.message));
p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log(m.type(), m.text().slice(0, 300)); });
await p.goto(`${process.env.URL ?? 'http://localhost:5199/last-seen/'}?step&quality=high#/proof`);
await p.waitForFunction(() => document.documentElement.dataset.ready === 'yes');
for (const t of marks.split(',').map(Number)) {
  await p.evaluate((t) => { const { proof } = window.lastSeen; for (let n = 0; n < 4000 && proof.t < t; n++) window.frame(1 / 30, t - proof.t < 0.2); }, t);
  await p.waitForTimeout(700);
  await p.evaluate(() => window.frame(0.001));
  await p.screenshot({ path: `${out}/${String(t).padStart(5, '0')}.png` });
}
if (process.env.TAP) { await p.keyboard.press('ArrowLeft'); await p.evaluate(() => { for (let i = 0; i < 30; i++) window.frame(1 / 30); }); await p.waitForTimeout(500); await p.screenshot({ path: `${out}/tap.png` }); }
await b.close();
