// Opens the page in a separate, fresh Firefox (no window) and saves a few moments.
// Usage: node scripts/firefox.mjs <outDir> <url>
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
const [dir, url] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });
const profile = mkdtempSync(`${tmpdir()}/ff-`);
const ff = spawn('firefox', ['--headless', '--no-remote', '--profile', profile, '--remote-debugging-port', '9333', '--width', '1280', '--height', '720', 'about:blank'], { stdio: 'ignore' });
let ws, id = 0;
const wait = new Map();
const send = (method, params = {}) => new Promise((ok, no) => { wait.set(++id, [ok, no]); ws.send(JSON.stringify({ id, method, params })); });
try {
  for (let i = 0; ; i++) {
    try { ws = new WebSocket('ws://127.0.0.1:9333/session'); await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; }); break; } catch (e) { if (i > 60) throw new Error('Firefox did not answer'); await new Promise((r) => setTimeout(r, 250)); }
  }
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id) { const [ok, no] = wait.get(d.id); d.type === 'error' ? no(new Error(d.message)) : ok(d.result); } else if (d.method === 'log.entryAdded' && d.params.level !== 'info') console.log(d.params.level, String(d.params.text).slice(0, 400));
  };
  await send('session.new', { capabilities: {} });
  await send('session.subscribe', { events: ['log.entryAdded'] });
  const context = (await send('browsingContext.getTree')).contexts[0].context;
  await send('browsingContext.setViewport', { context, viewport: { width: 1280, height: 720 } });
  await send('browsingContext.navigate', { context, url: `${url}?step&quality=low`, wait: 'complete' });
  const run = async (expression) => { const r = await send('script.evaluate', { expression, target: { context }, awaitPromise: true }); if (r.type === 'exception') throw new Error(r.exceptionDetails.text); return r.result.value; };
  console.log(await run(`(async () => { for (let i = 0; i < 300 && !document.documentElement.dataset.ready; i++) await new Promise((r) => setTimeout(r, 100)); const g = window.lastSeen?.world.renderer.getContext(); const e = g?.getExtension('WEBGL_debug_renderer_info'); return document.documentElement.dataset.ready + ' ' + navigator.userAgent.split(' ').pop() + ' ' + g?.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : g.RENDERER) + ', particles on GPU: ' + window.lastSeen?.cloud.onGpu; })()`));
  for (const [ph, t] of [['opening', 11], ['lost', 12], ['ask', 1.4], ['here', 1.7], ['end', 6]]) {
    await run(`(async () => { const { tale, reveal } = window.lastSeen; const ph = { ask: 'above', here: 'above' }['${ph}'] ?? '${ph}', t = ${t} + ({ ask: reveal.at.ask, here: reveal.at.marker }['${ph}'] ?? 0); if (ph !== 'opening') tale.search(); for (let n = 0; n < 6000 && !(tale.phase === ph && tale.t >= t); n++) window.frame(1 / 30, tale.phase === ph && tale.t > t - 0.4); await new Promise((r) => setTimeout(r, 900)); window.frame(0.001); await new Promise((r) => setTimeout(r, 300)); window.frame(0.001); return tale.phase + ' ' + tale.t.toFixed(1) + ' | ' + document.querySelector('#tag').innerText.replace('\\n', ' / ') + ' | ' + document.querySelector('#say').innerText.replaceAll('\\n', ' '); })()`).then(console.log);
    writeFileSync(`${dir}/${ph}.png`, Buffer.from((await send('browsingContext.captureScreenshot', { context })).data, 'base64'));
  }
} finally { ff.kill(); await new Promise((r) => ff.once('exit', r)); rmSync(profile, { recursive: true, force: true }); }
process.exit(0);
