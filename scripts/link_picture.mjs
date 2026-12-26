// The picture that other sites show beside a link to this page: 1200x630, the dark sea with the one warm light.
// Usage: node scripts/link_picture.mjs [out.jpg] [seconds into the night shot], with the dev server running. Needs ffmpeg.
import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { chromium } from '@playwright/test';
const [out = 'public/link.jpg', at = '14.5'] = process.argv.slice(2);
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=gl-egl', '--ozone-platform=headless', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1200, height: 630 } });
await p.goto(`http://localhost:${process.env.PORT ?? 5199}/last-seen/?step&quality=high`);
await p.waitForFunction(() => document.documentElement.dataset.ready === 'yes');
await p.addStyleTag({ content: `#stage, #corner, #labels, #wait { display: none !important } #sea { transition: none !important }
  #link { position: fixed; inset: auto auto 52px 60px; margin: 0; color: #edf3f3; font: 600 58px/1.12 'Archivo Variable', Archivo, sans-serif; font-stretch: 104%; letter-spacing: -0.014em; text-shadow: 0 0 24px rgb(0 0 0 / 0.5); }
  #link small { display: block; margin-bottom: 18px; font-size: 27px; font-weight: 640; font-stretch: 118%; letter-spacing: 0.01em; }` });
await p.evaluate((at) => {
  const { tale } = window.lastSeen;
  tale.search();
  for (let i = 0; i < 6000 && !(tale.phase === 'lost' && tale.t >= at); i++) window.frame(1 / 30, tale.phase === 'lost' && at - tale.t < 1);
  document.body.insertAdjacentHTML('beforeend', '<p id="link"><small>Last Seen</small>One tank of diesel.<br>Where would you look?</p>');
}, +at);
await p.evaluate(() => document.fonts.ready);
await p.screenshot({ path: `${out}.png` });
await b.close();
execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', `${out}.png`, '-q:v', '3', out]);
rmSync(`${out}.png`);
