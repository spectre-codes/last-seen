// Plays the story in real time and reports frame rates from the gaps between frames.
// Usage: node scripts/fps.mjs <WxH> <window|hidden> <query> [cpu slowdown] [part: all|start|climb]
// "start" stops when the search begins and "climb" jumps to the climb: under 30 s each. "all" takes about 75 s.
// "window" opens a real Chrome window with a fresh profile; "hidden" uses the same GPU without one.
import { chromium } from '@playwright/test';
const [size, mode, query = '', slow = '1', part = 'all'] = process.argv.slice(2);
const [width, height] = size.split('x').map(Number);
const hidden = mode !== 'window';
const args = hidden ? ['--use-angle=gl-egl', '--ozone-platform=headless', '--ignore-gpu-blocklist'] : [`--window-size=${width},${height + 90}`, '--ozone-platform-hint=auto', '--ignore-gpu-blocklist'];
const b = await chromium.launch({ channel: 'chrome', headless: hidden, args });
const p = await b.newPage({ viewport: { width, height } });
p.on('pageerror', (e) => console.log('ERROR', e.message));
const cdp = await p.context().newCDPSession(p);
if (+slow > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: +slow });
const t0 = Date.now();
await p.goto(`${process.env.URL ?? 'http://localhost:5199/last-seen/'}?${query}`);
await p.waitForFunction(() => document.documentElement.dataset.ready === 'yes', null, { timeout: 60000 });
const ready = Date.now() - t0;
const out = await p.evaluate((part) => new Promise((done) => {
  const { tale, governor, world } = window.lastSeen;
  const got = {}; const notes = [], long = [];
  let last = performance.now(), seen = '';
  const gl = world.renderer.getContext();
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : '?';
  const tick = (now) => {
    const ph = tale.phase;
    if (ph !== seen) { notes.push(`${ph}: ${governor.tier} x${governor.scale.toFixed(2)}`); seen = ph; if (ph === 'plan') tale.searchLastSeen(); }
    else (got[ph] ??= []).push(now - last);
    if (now - last > 30) long.push(`${ph}@${tale.t.toFixed(1)}:${(now - last).toFixed(0)}(x${governor.scale.toFixed(2)})`);
    last = now;
    if (ph === 'opening' && tale.t > 11) tale.search();
    if ((ph === 'end' && tale.t > 3) || (part === 'start' && ph === 'run')) return done({ got, notes, long, gpu, canvas: [innerWidth, innerHeight, devicePixelRatio, world.renderHeight] });
    requestAnimationFrame(tick);
  };
  if (part === 'climb') tale.skip();
  requestAnimationFrame(tick);
}), part);
console.log(`${size} ${mode} ${query || 'auto'} cpu/${slow}  GPU: ${out.gpu}`);
console.log(`page ready ${ready} ms; page ${out.canvas.slice(0, 2).join('x')} at ${out.canvas[2]}x, drawn ${out.canvas[3]} lines at the end`);
const stat = (a) => { const s = [...a].sort((x, y) => x - y); const worst = s.slice(Math.floor(s.length * 0.99)); return `median ${(1000 / s[s.length >> 1]).toFixed(0)}  mean ${(1000 * s.length / s.reduce((x, y) => x + y, 0)).toFixed(0)}  worst 1% ${(1000 * worst.length / worst.reduce((x, y) => x + y, 0)).toFixed(0)} fps  (${s.length} frames, longest ${s.at(-1).toFixed(0)} ms)`; };
for (const [k, v] of Object.entries(out.got)) console.log(`  ${k.padEnd(8)} ${stat(v)}`);
console.log(`  all      ${stat(Object.values(out.got).flat())}`);
console.log('  ' + out.notes.join('  '));
if (process.env.LONG) console.log('  slow frames: ' + out.long.join(' '));
await b.close();
