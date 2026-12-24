// Serves dist/ at /last-seen/ like GitHub Pages does, or opens a public URL, in a clean profile.
// Usage: node scripts/open_build.mjs <screenshot.png> [url]
import { spawn } from 'node:child_process';
import { chromium } from '@playwright/test';

const [shot, publicUrl] = process.argv.slice(2);
const server = publicUrl ? null : spawn('npx', ['vite', 'preview', '--port', '5188', '--strictPort'], { stdio: 'ignore', detached: true });
const url = publicUrl ?? 'http://localhost:5188/last-seen/';
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=gl-egl', '--ozone-platform=headless', '--ignore-gpu-blocklist'] });
let bad = 0;
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => { bad++; console.log('page error:', e.message); });
  page.on('response', (r) => { if (r.status() >= 400 && !r.url().endsWith('favicon.ico')) { bad++; console.log(r.status(), r.url()); } });
  for (let i = 0; ; i++) {
    try { await page.goto(url); break; } catch (e) { if (i > 40) throw e; await new Promise((r) => setTimeout(r, 150)); }
  }
  await page.waitForTimeout(4000);
  await page.screenshot({ path: shot });
  const type = await page.evaluate(() => `${getComputedStyle(document.querySelector('#say') ?? document.body).fontFamily} | loaded: ${[...document.fonts].some((f) => f.family.includes('Archivo') && f.status === 'loaded')}`);
  console.log('typeface:', type);
  if (!type.startsWith('Archivo') || !type.endsWith('true')) { bad++; console.log('the page is not set in Archivo'); }
  console.log('text on the page:', (await page.locator('body').innerText()).slice(0, 400));
  console.log(bad ? `${bad} problem(s)` : 'no page errors, nothing missing');
} finally {
  await browser.close();
  if (server) try { process.kill(-server.pid); } catch { /* it had already stopped */ }
}
process.exitCode = bad ? 1 : 0;
