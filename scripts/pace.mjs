// Plays the story at normal speed and reports frame times for each shot, and the quality the page settled on.
//   node scripts/pace.mjs [WxH] [query]        the whole film, 80 s
//   FROM=above node scripts/pace.mjs ...        only from that shot on; everything before it is skipped without drawing
// Run it alone: anything else on the graphics card spoils the times.
import { chromium } from '@playwright/test';
const [width, height] = (process.argv[2] ?? '1920x1080').split('x').map(Number);
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=gl-egl', '--ozone-platform=headless', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width, height } });
p.on('pageerror', (e) => console.log('ERROR', e.message));
await p.goto(`${process.env.URL ?? 'http://localhost:5199/last-seen/'}?${process.argv[3] ?? ''}`);
await p.waitForFunction(() => document.documentElement.dataset.ready === 'yes', null, { timeout: 60000 });
const r = await p.evaluate((from) => new Promise((done) => {
  const { tale, governor, world, reveal } = window.lastSeen;
  // The two shots with one light for each run are measured on their own.
  const shot = () => { const { at } = reveal, { phase, t } = tale; return phase !== 'above' ? phase : t > at.ask - 0.5 && t < at.app ? 'where?' : t > at.marker ? 'was here' : phase; };
  if (from) { tale.search(); for (let i = 0; i < 9000 && tale.phase !== from; i++) tale.step(1 / 30, false); }
  const by = {}; let last = performance.now();
  const tick = (now) => {
    const k = shot(); (by[k] ??= { ms: [], rungs: new Set() }).ms.push(now - last); by[k].rungs.add(governor.at); last = now;
    if (tale.phase === 'opening' && tale.t > 9.3) document.querySelector('#acts .main')?.click();
    if (tale.phase === 'end' && tale.t > 6) {
      const gl = world.renderer.getContext(), i = gl.getExtension('WEBGL_debug_renderer_info');
      return done({ gpu: gl.getParameter(i.UNMASKED_RENDERER_WEBGL), by: Object.entries(by).map(([k, v]) => [k, v.ms, [...v.rungs]]) });
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}), process.env.FROM ?? '');
const mid = (a, q = 0.5) => [...a].sort((x, y) => x - y)[Math.floor(q * (a.length - 1))];
console.log(r.gpu);
for (const [k, ms, rungs] of r.by) console.log(`${k.padEnd(8)} ${String(ms.length).padStart(5)} frames   median ${mid(ms).toFixed(1)} ms (${(1000 / mid(ms)).toFixed(0)} a second)   slowest 5% ${mid(ms, 0.95).toFixed(1)} ms   longest ${Math.max(...ms).toFixed(0)} ms   quality step ${rungs.join(', ')}`);
await b.close();
