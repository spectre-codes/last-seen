// Records the story. Pictures are drawn one by one on a fixed clock, so the film is smooth whatever the machine;
// sound comes from a separate live run. Usage:
//   node scripts/record.mjs frames <dir> <WxH> <fps> <from s> <to s>     (run several ranges at once)
//   node scripts/record.mjs clip <dir> <WxH> <fps> <phase> <from s> <to s> <first frame number>   (times within one phase)
// QUERY adds page options, e.g. QUERY=telling=passes. scripts/clip.sh runs the ranges and joins them.
//   node scripts/record.mjs sound <out.webm>
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
const [what, out, size = '1280x720', fpsArg = '30', ...rest] = process.argv.slice(2);
const [from = '0', to = '999'] = rest;
const [width, height] = size.split('x').map(Number);
const fps = +fpsArg;
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=gl-egl', '--ozone-platform=headless', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage({ viewport: { width, height } });
p.on('pageerror', (e) => console.log('ERROR', e.message));
// The visitor: waits, searches, draws a loose spiral round the last seen point, watches.
const visitor = () => {
  const route = Array.from({ length: 1400 }, (_, k) => { const a = k / 60; const r = 0.6 + a * 1.02 + 0.35 * Math.sin(a * 2.3); return [-r * Math.cos(a) * 1.08, r * Math.sin(a) + 0.5 * Math.sin(a * 0.7)]; });
  let k = 0;
  window.visit = (tale) => {
    if (tale.phase === 'opening' && tale.t > 11.6) document.querySelector('#acts .main')?.click();
    if (tale.phase === 'plan' && tale.t > 1.8) for (const n = Math.min(route.length, (tale.t - 1.8) * 170); k < n; k++) tale.steer(...route[k]);
  };
};
await p.addInitScript(visitor);
if (what === 'sound') {
  await p.addInitScript(() => {
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (to, ...r) {
      if (to === this.context.destination && !window.tape) { window.tape = this.context.createMediaStreamDestination(); connect.call(this, window.tape); }
      return connect.call(this, to, ...r);
    };
  });
  await p.goto(`${process.env.URL ?? 'http://localhost:5199/last-seen/'}?quality=low`);
  await p.waitForFunction(() => document.documentElement.dataset.ready === 'yes');
  await p.mouse.click(5, 5);
  const data = await p.evaluate(() => new Promise((done) => {
    const { tale } = window.lastSeen;
    const rec = new MediaRecorder(window.tape.stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 160000 });
    const parts = [], marks = [];
    let seen = '', t0 = performance.now();
    rec.ondataavailable = (e) => parts.push(e.data);
    rec.onstop = async () => { const u = new Uint8Array(await new Blob(parts).arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); done({ b64: btoa(s), marks }); };
    const lag = tale.t;
    rec.start();
    const tick = () => {
      if (tale.phase !== seen) { seen = tale.phase; marks.push([seen, (performance.now() - t0) / 1000 + lag]); }
      window.visit(tale);
      if (tale.phase === 'end' && tale.t > 6) return rec.stop();
      requestAnimationFrame(tick);
    };
    tick();
  }));
  writeFileSync(out, Buffer.from(data.b64, 'base64'));
  console.log(JSON.stringify(data.marks));
} else {
  mkdirSync(out, { recursive: true });
  await p.goto(`${process.env.URL ?? 'http://localhost:5199/last-seen/'}?step&quality=high&${process.env.QUERY ?? ''}`);
  await p.waitForFunction(() => document.documentElement.dataset.ready === 'yes');
  // Fades and timers follow the film's clock too.
  await p.evaluate(() => {
    let now = 0; const queue = new Map(); let id = 1e6;
    window.setTimeout = (f, ms = 0) => { queue.set(++id, [now + ms, f]); return id; };
    window.clearTimeout = (i) => queue.delete(i);
    window.advance = (ms, draw) => {
      now += ms;
      for (const [i, [at, f]] of queue) if (at <= now) { queue.delete(i); f(); }
      window.visit(window.lastSeen.tale);
      window.frame(ms / 1000, draw);
      for (const a of document.getAnimations()) { a.pause(); a.currentTime = (a.currentTime ?? 0) + ms; if (a.currentTime >= a.effect.getComputedTiming().endTime) a.finish(); }
      return `${window.lastSeen.tale.phase} ${window.lastSeen.tale.t.toFixed(2)}`;
    };
  });
  if (what === 'clip') {
    const [phase, t0, t1, first] = [rest[0], +rest[1], +rest[2], +(rest[3] ?? 0)];
    // Run up to the moment unseen, but draw the last seconds: clouds and foam remember earlier frames.
    const got = await p.evaluate(([ph, t0, ms]) => { const { tale } = window.lastSeen; if (ph !== 'opening') tale.search(); for (let n = 0; n < 9000 && !(tale.phase === ph && tale.t >= t0 - ms / 2000); n++) window.advance(ms, tale.phase === ph && t0 - tale.t < 4); return tale.phase; }, [phase, t0, 1000 / fps]);
    if (got !== phase) throw new Error(`wanted ${phase}, the story is at ${got}`);
    for (let i = 0; i < Math.round((t1 - t0) * fps); i++) {
      await p.screenshot({ path: `${out}/${String(first + i).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 94 });
      await p.evaluate((ms) => window.advance(ms, true), 1000 / fps);
    }
    await b.close();
    process.exit(0);
  }
  const [a, z] = [Math.round(+from * fps), Math.round(+to * fps)];
  let seen = '';
  // Everything before the range runs unseen, except the last four seconds: clouds and foam remember earlier frames.
  await p.evaluate(([n, ms]) => { for (let i = 0; i < n; i++) window.advance(ms, i > n - 4000 / ms || window.lastSeen.tale.phase === 'opening' && window.lastSeen.tale.t > 9); }, [a, 1000 / fps]);
  for (let i = a; i < z; i++) {
    const s = await p.evaluate((ms) => window.advance(ms, true), 1000 / fps);
    if (s.split(' ')[0] !== seen) { seen = s.split(' ')[0]; console.log(`${(i / fps).toFixed(2)} s: ${s}`); }
    if (s.startsWith('end') && +s.split(' ')[1] > 6) break;
    await p.screenshot({ path: `${out}/${String(i).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 94 });
  }
}
await b.close();
