// Plays the whole story without a visitor and reports any camera value, height or number that is not finite.
//   node scripts/check_numbers.mjs [first frame offset, s]      (another offset meets other waves)
import { chromium } from '@playwright/test';
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=gl-egl', '--ozone-platform=headless', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 480, height: 270 } });
await p.goto(`${process.env.URL ?? 'http://localhost:5199/last-seen/'}?step&quality=low`);
await p.waitForFunction(() => document.documentElement.dataset.ready === 'yes');
const r = await p.evaluate((wait) => {
  const { tale } = window.lastSeen; const bad = []; let lowest = 1e9, n = 0;
  for (; n < 9000 && !(tale.phase === 'end' && tale.t > 6); n++) {
    if (tale.phase === 'opening' && tale.t > 9.3 + wait) tale.search();
    window.frame(0.1, n % 3 === 0);
    const s = tale.status(); lowest = Math.min(lowest, s.alt);
    for (const [k, v] of [...Object.entries(s), ...Object.entries(tale.cam)]) if (typeof v === 'number' && !Number.isFinite(v)) bad.push(`${s.phase} ${s.t.toFixed(1)} ${k}`);
  }
  return { frames: n, last: tale.phase, lowest: +lowest.toFixed(2), bad: bad.length, first: bad.slice(0, 5) };
}, +(process.argv[2] ?? 0));
console.log(JSON.stringify(r));
await b.close();
process.exit(r.bad || r.last !== 'end' ? 1 : 0);
