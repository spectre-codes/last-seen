// Plays the other parts of the app at normal speed and reports frame times.   node scripts/pace_rooms.mjs [WxH] [room,room]
import { chromium } from '@playwright/test';
const [width, height] = (process.argv[2] ?? '1920x1080').split('x').map(Number);
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=gl-egl', '--ozone-platform=headless', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width, height } });
p.on('pageerror', (e) => console.log('ERROR', e.message));
await p.goto(`${process.env.URL ?? 'http://localhost:5199/last-seen/'}#/proof`);
await p.waitForFunction(() => document.documentElement.dataset.ready === 'yes', null, { timeout: 60000 });
const mid = (a, q = 0.5) => [...a].sort((x, y) => x - y)[Math.floor(q * (a.length - 1))];
for (const [room, s] of [['proof', 30], ['search', 14], ['sealed', 8], ['beat', 16]].filter(([r]) => !process.argv[3] || process.argv[3].split(',').includes(r))) {
  const r = await p.evaluate(([room, s]) => new Promise((done) => {
    location.hash = `#/${room}`;
    // In the game somebody has to choose: after six seconds, 20 km east.
    if (room === 'beat') setTimeout(() => window.lastSeen.beat.choose([20, 0]), 6000);
    const { governor } = window.lastSeen; const ms = []; const rungs = new Set(); const t0 = performance.now(); let last = t0;
    const tick = (now) => { if (now - t0 > 700) { ms.push(now - last); rungs.add(governor.at); } last = now; now - t0 > s * 1000 ? done({ ms, rungs: [...rungs] }) : requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }), [room, s]);
  console.log(`${room.padEnd(8)} ${String(r.ms.length).padStart(5)} frames   median ${mid(r.ms).toFixed(1)} ms (${(1000 / mid(r.ms)).toFixed(0)} a second)   slowest 5% ${mid(r.ms, 0.95).toFixed(1)} ms   longest ${Math.max(...r.ms).toFixed(0)} ms   quality step ${r.rungs.join(', ')}`);
}
await b.close();
