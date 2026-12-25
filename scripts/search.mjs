// Pictures of the search tool. Usage: node scripts/search.mjs <outDir> <WxH> [hash]
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
const [out, size = '1920x1080', hash = '#/search'] = process.argv.slice(2);
const [width, height] = size.split('x').map(Number);
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=gl-egl', '--ozone-platform=headless', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width, height }, timezoneId: 'Asia/Karachi' });
p.on('pageerror', (e) => console.log('ERROR', e.message));
p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log(m.type(), m.text().slice(0, 300)); });
await p.goto(`${process.env.URL ?? 'http://localhost:5199/last-seen/'}?step&quality=high${hash}`);
await p.waitForFunction(() => document.documentElement.dataset.ready === 'yes');
await p.waitForFunction(() => window.lastSeen.tool.now, null, { timeout: 30000 });
const shot = async (n) => { await p.waitForTimeout(700); await p.evaluate(() => window.frame(0.001)); await p.screenshot({ path: `${out}/${n}.png` }); };
for (const t of [1.2, 4, 6.8, 9, 12.5]) { await p.evaluate((t) => { const { tool } = window.lastSeen; while (tool.t < t) window.frame(1 / 30, t - tool.t < 0.1); }, t); await shot(`t${String(t).padStart(4, '0')}`); }
await p.click('[data-go=card]'); await p.waitForTimeout(500); await p.screenshot({ path: `${out}/u_card.png` });
await p.pdf?.({ path: `${out}/card.pdf`, preferCSSPageSize: true }).catch((e) => console.log('pdf', e.message));
await p.click('#card .tools button:nth-child(2)');
await p.click('[data-go=nothing]'); await p.click('#next button'); await p.waitForFunction(() => window.lastSeen.tool.done.length > 1, null, { timeout: 25000 }); await p.evaluate(() => { for (let i = 0; i < 400; i++) window.frame(1 / 30, i > 397); }); await shot('v_again');
await p.click('[data-go=form]'); await shot('w_form');
await b.close();
