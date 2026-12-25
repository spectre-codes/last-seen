// Opens a build the way GitHub Pages serves it (plain files under /last-seen/) and checks every part at every screen size:
// nothing missing, no error, nothing cut off, no words over other words.
//   node scripts/fit_check.mjs <dist folder> <picture folder>
import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { chromium } from '@playwright/test';

const [dist, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.woff2': 'font/woff2', '.bin': 'application/octet-stream', '.svg': 'image/svg+xml' };
const server = createServer(async (q, r) => {
  const path = decodeURIComponent(q.url.split('?')[0]);
  const file = path === '/last-seen/' ? 'index.html' : path.startsWith('/last-seen/') ? normalize(path.slice(11)) : null;
  try {
    if (!file || file.startsWith('..')) throw 0;
    const b = await readFile(join(dist, file));
    r.writeHead(200, { 'content-type': TYPE[extname(file)] ?? 'application/octet-stream' }).end(b);
  } catch { r.writeHead(404).end(); }
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${server.address().port}/last-seen/`;
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=gl-egl', '--ozone-platform=headless', '--ignore-gpu-blocklist'] });
const SIZES = [[1920, 1050], [1536, 730], [1366, 650], [390, 844]];
const PARTS = [['film', ''], ['pacific', '#/pacific'], ['atlantic', '#/atlantic'], ['proof', '#/proof'], ['search', '#/search'], ['sealed', '#/sealed'], ['beat', '#/beat?buoy=7810887'], ['beat-near', '#/beat?buoy=4301639']];
let bad = 0;
const say = (where, what) => { bad++; console.log(`PROBLEM  ${where}: ${what}`); };

/** Everything that shows words, and whether it is on the screen and clear of the rest. */
const look = () => {
  const seen = (e) => { for (let n = e; n && n !== document.body; n = n.parentElement) { const c = getComputedStyle(n); if (n.hidden || c.display === 'none' || c.visibility === 'hidden' || +c.opacity < 0.05) return false; } return true; };
  const bits = [];
  for (const [name, sel] of [['title', '#title'], ['tag', '#tag'], ['number', '#num'], ['words', '#say'], ['line', '#checked'], ['button', '#acts button'], ['photo', '#photo'], ['corner', '#corner button'], ['call', '#call'], ['panel', '.panel']]) {
    for (const e of document.querySelectorAll(sel)) {
      const b = e.getBoundingClientRect();
      if (b.width < 2 || b.height < 2 || !seen(e) || !(e.innerText?.trim() || e.querySelector('img'))) continue;
      bits.push({ name: name === 'button' || name === 'corner' ? `${name} "${e.innerText}"` : name, x: b.left, y: b.top, r: b.right, b: b.bottom, scrolls: e.scrollHeight > e.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(e).overflowY) });
    }
  }
  const wrong = [];
  for (const q of bits) if (q.x < -1 || q.y < -1 || q.r > innerWidth + 1 || q.b > innerHeight + 1) wrong.push(`${q.name} is cut off (${[q.x, q.y, q.r, q.b].map(Math.round)})`);
  bits.forEach((p, i) => bits.slice(i + 1).forEach((q) => { const w = Math.min(p.r, q.r) - Math.max(p.x, q.x); const h = Math.min(p.b, q.b) - Math.max(p.y, q.y); if (w > 3 && h > 3) wrong.push(`${p.name} and ${q.name} overlap by ${Math.round(w)}x${Math.round(h)}`); }));
  if (document.documentElement.scrollWidth > innerWidth + 1) wrong.push('the page scrolls sideways');
  return { wrong, count: bits.length, scrolls: bits.some((q) => q.scrolls) };
};
const visit = async ([w, h], [name, hash]) => {
  const phone = w < 700;
  const page = await browser.newPage({ viewport: { width: w, height: h }, hasTouch: phone, isMobile: phone });
  const where = `${name} ${w}x${h}`;
  page.on('pageerror', (e) => say(where, e.message));
  page.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('raw.githubusercontent.com') && !r.url().endsWith('favicon.ico')) say(where, `${r.status()} ${r.url()}`); });
  page.on('request', (q) => { if (/i8\.gz|\.csv/.test(q.url())) say(where, `loads ${q.url()}`); });
  await page.goto(`${url}?step&quality=low${hash}`);
  await page.waitForFunction(() => document.documentElement.dataset.ready === 'yes', null, { timeout: 60000 });
  const shots = !hash || name === 'pacific' || name === 'atlantic' ? [['opening', 8.5], ['above', 18], ['end', 3], ['end', 8]] : hash.startsWith('#/beat') ? [['look', 0], ['rest', 0]] : [['rest', 0]];
  if (hash.startsWith('#/beat')) await page.waitForFunction(() => !!window.lastSeen.beat.round, null, { timeout: 20000 });
  if (hash === '#/sealed') await page.waitForFunction(() => /No live data|predictions, locked/.test(document.querySelector('#sealed').innerText), null, { timeout: 20000, polling: 200 }).catch(() => {});
  for (const [phase, t] of shots) {
    await page.evaluate(([phase, t]) => {
      const { tale, proof, tool, rounds, beat } = window.lastSeen;
      if (phase === 'look') { for (let i = 0; i < 90; i++) window.frame(1 / 30, i > 85); return; }
      if (beat.round && !beat.you) { beat.choose([14, -9]); beat.skip(); }
      if (phase === 'rest') { window.frame(0.01); proof.skip(); tool.skip(); rounds.skip(); for (let i = 0; i < 90; i++) window.frame(1 / 30, i > 85); return; }
      for (let i = 0; i < 6000 && !(tale.phase === phase && tale.t >= t); i++) { if (tale.phase === 'opening' && phase !== 'opening') tale.search(); window.frame(1 / 30, false); }
      for (let i = 0; i < 3; i++) window.frame(0.01);
    }, [phase, t]);
    await page.waitForTimeout(900);
    await page.evaluate(() => window.frame(0.01));
    await page.waitForTimeout(700);
    const r = await page.evaluate(look);
    r.wrong.forEach((x) => say(`${where} ${phase} ${t}`, x));
    if (name === 'proof') {
      // The 173 fit without scrolling and the heading of 2022 shows under them. The rest is reached by scrolling.
      const see = await page.evaluate(() => { const box = document.querySelector('#proof').getBoundingClientRect(); return ['[data-go=again]', '#big-title'].map((s) => { const b = document.querySelector(s).getBoundingClientRect(); return b.top >= box.top && b.top + b.height * 0.6 <= box.bottom; }); });
      if (!phone && see.includes(false)) say(where, `the 173 or the next heading lie below the edge (${see})`);
      await page.screenshot({ path: `${out}/${w}_${name}_top.png` });
      await page.evaluate(() => { const e = document.querySelector('#proof'); e.scrollTop = document.querySelector('#big').offsetTop - 8; });
      await page.screenshot({ path: `${out}/${w}_${name}_2022.png` });
      await page.evaluate(() => { const e = document.querySelector('#proof'); e.scrollTop = 1e6; });
    } else if (r.scrolls && !phone) say(where, 'the panel has to be scrolled');
    if (!r.count) say(where, 'no words on the page');
    await page.screenshot({ path: `${out}/${w}_${name}_${phase}${t}.png` });
  }
  await page.close();
};
const jobs = SIZES.flatMap((s) => PARTS.map((p) => [s, p]));
await Promise.all([0, 1, 2, 3].map(async () => { while (jobs.length) { const [s, p] = jobs.shift(); await visit(s, p).catch((e) => say(`${p[0]} ${s}`, e.message.slice(0, 300))); } }));
await browser.close();
server.close();
console.log(bad ? `${bad} problem(s)` : 'every part at every size: nothing missing, nothing cut off, no words over words');
process.exitCode = bad ? 1 : 0;
