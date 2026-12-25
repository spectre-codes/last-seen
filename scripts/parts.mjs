// GPU milliseconds for each part of the frame at points in the story. Usage: node scripts/parts.mjs [WxH] [quality]
import { chromium } from '@playwright/test';
const [width, height] = (process.argv[2] ?? '1920x1080').split('x').map(Number);
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=gl-egl', '--ozone-platform=headless', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width, height } });
p.on('pageerror', (e) => console.log('ERROR', e.message));
await p.goto(`http://localhost:5199/last-seen/?step&quality=${process.argv[3] ?? 'high'}`);
await p.waitForFunction(() => document.documentElement.dataset.ready === 'yes');
const SHOTS = [['opening', 3], ['opening', 8], ['rise', 2.4], ['rise', 3.6], ['run', 4], ['dead', 2], ['lost', 4.8], ['lost', 11.5], ['above', 1], ['above', 8], ['above', 19], ['dive', 2], ['dive', 4], ['end', 3]];
for (const [ph, t] of SHOTS) {
  console.log(await p.evaluate(async ([ph, t]) => {
    const { tale, world } = window.lastSeen;
    for (let n = 0; n < 5000 && !(tale.phase === ph && tale.t >= t); n++) {
      if (tale.phase === 'opening' && ph !== 'opening') tale.search();
      window.frame(1 / 30, false);
    }
    world.timer.on = true;
    const sums = new Map(); 
    for (let i = 0; i < 48; i++) { window.frame(0.001); if (i % 4 === 3) await new Promise((r) => setTimeout(r, 25)); }
    for (const [k, v] of world.timer.ms) sums.set(k, v);
    world.timer.on = false; world.timer.ms.clear();
    let all = 0; const parts = [...sums].map(([k, v]) => { all += k === 'env' ? v / 6 : v; return `${k} ${v.toFixed(1)}`; });
    return `${(ph + ' ' + t).padEnd(11)} ${all.toFixed(1).padStart(5)} ms   ${parts.join('  ')}`;
  }, [ph, t]));
}
await b.close();
