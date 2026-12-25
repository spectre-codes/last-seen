// Plays the story on a scripted clock and saves frames.
// Usage: node scripts/film.mjs <outDir> <WxH> <how: square|skip|draw> <marks: "phase:sec,phase:sec"> [query]
// Marks are phase times, e.g. "opening:2,run:3,dead:2,lost:5,above:12,end:1". With "draw" the visitor's own search follows the film.
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
const [dir, size, how, list, query = ''] = process.argv.slice(2);
const [width, height] = size.split('x').map(Number);
mkdirSync(dir, { recursive: true });
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=gl-egl', '--ozone-platform=headless', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width, height } });
p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log(m.text().slice(0, 600)); });
p.on('pageerror', (e) => console.log('ERROR', e.message));
await p.goto(`http://localhost:${process.env.PORT ?? 5199}/last-seen/?step&${query}`);
await p.waitForFunction(() => document.documentElement.dataset.ready === 'yes');
const marks = list.split(',').map((m) => { const [ph, t] = m.split(':'); return { ph, t: +t }; });
let i = 0;
for (const { ph, t } of marks) {
  const r = await p.evaluate(async ([ph, t, how]) => {
    const { tale } = window.lastSeen;
    const order = how === 'draw' ? ['plan', 'run', 'dead', 'above', 'dive', 'end'] : ['opening', 'rise', 'run', 'dead', 'lost', 'above', 'dive', 'end'];
    if (how === 'draw' && !tale.own) { tale.again(); for (let n = 0; n < 60 && tale.phase !== 'plan'; n++) window.frame(1 / 30, false); }
    for (let n = 0; n < 9000; n++) {
      const past = order.indexOf(tale.phase) > order.indexOf(ph);
      if ((tale.phase === ph && tale.t >= t) || past) return `${tale.phase} ${tale.t.toFixed(2)}`;
      if (tale.phase === 'opening' && ph !== 'opening') { how === 'skip' ? tale.skip() : tale.search(); }
      if (how === 'draw' && tale.phase === 'plan' && ph !== 'plan' && !tale.drove) {
        tale.drove = true;
        for (let k = 0; k < 900; k++) { const a = k / 40; tale.steer(-2 - a * 1.1 * Math.cos(a), 1 + a * 1.0 * Math.sin(a)); }
      }
      // Only the last frames before a mark are drawn: enough for the foam to settle.
      window.frame(1 / 30, tale.phase === ph && t - tale.t < 0.5);
    }
    return 'gave up';
  }, [ph, t, how]);
  await p.waitForTimeout(process.env.STILL ? 1400 : ph === 'end' || ph === 'opening' || ph === 'plan' ? 950 : 300);
  await p.evaluate(() => window.frame(0.001));
  const f = `${dir}/${String(i++).padStart(2, '0')}_${ph}_${t}.png`;
  await p.screenshot({ path: f });
  console.log(f.split('/').pop(), '->', r);
}
await b.close();
