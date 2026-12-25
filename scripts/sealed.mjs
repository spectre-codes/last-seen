// Pictures of the sealed rounds. URL=http://localhost:5197/last-seen/ node scripts/sealed.mjs <outDir> <WxH>
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
const [out, size = '1920x1080'] = process.argv.slice(2);
const [width, height] = size.split('x').map(Number);
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=gl-egl', '--ozone-platform=headless', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width, height }, timezoneId: 'Asia/Karachi' });
p.on('pageerror', (e) => console.log('ERROR', e.message));
p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log(m.type(), m.text().slice(0, 200)); });
await p.goto(`${process.env.URL ?? 'http://localhost:5197/last-seen/'}?step&quality=high#/sealed`);
await p.waitForFunction(() => document.documentElement.dataset.ready === 'yes');
await p.waitForTimeout(1200);
const shot = async (n) => { await p.evaluate(() => { for (let i = 0; i < 3; i++) window.frame(0.01); }); await p.waitForTimeout(700); await p.evaluate(() => window.frame(0.001)); await p.screenshot({ path: `${out}/${n}.png` }); };
const to = (t) => p.evaluate((t) => { const { rounds } = window.lastSeen; for (let i = 0; i < 900 && rounds.t < t; i++) window.frame(1 / 30, false); }, t);
await to(3.6); await shot('a'); await to(12); await shot('b');
await p.locator('#sea').focus(); await p.keyboard.press('ArrowRight'); await shot('c');
await b.close();
