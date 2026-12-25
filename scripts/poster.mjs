// The poster: one still of the film without words, wide and tall. It is on the screen before any code has run.
// Usage: node scripts/poster.mjs [seconds into the opening] [out dir], with the dev server running. Needs ffmpeg.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { chromium } from '@playwright/test';
const [at = '10', dir = 'public'] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=gl-egl', '--ozone-platform=headless', '--ignore-gpu-blocklist'] });
await Promise.all([['poster', 1920, 1080], ['poster-tall', 780, 1688]].map(async ([name, width, height]) => {
  const p = await b.newPage({ viewport: { width, height } });
  await p.goto(`http://localhost:${process.env.PORT ?? 5199}/last-seen/?step&quality=high`);
  await p.waitForFunction(() => document.documentElement.dataset.ready === 'yes');
  await p.addStyleTag({ content: '#stage, #corner, #labels, #wait { display: none !important } #sea { transition: none !important }' });
  await p.evaluate((at) => { const { tale } = window.lastSeen; while (tale.t < at) window.frame(1 / 30, at - tale.t < 1); }, +at);
  await p.screenshot({ path: `${dir}/${name}.png` });
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', `${dir}/${name}.png`, '-c:v', 'libwebp', '-quality', '82', `${dir}/${name}.webp`]);
  rmSync(`${dir}/${name}.png`);
}));
await b.close();
