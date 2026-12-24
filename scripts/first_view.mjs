// Time from opening the page to the first drawn sea, on a slowed connection with an empty cache.
// Usage: node scripts/first_view.mjs <url> [Mbit/s] [round trip ms]
import { chromium } from '@playwright/test';
const [url, mbit = '10', rtt = '40'] = process.argv.slice(2);
const times = [];
for (let i = 0; i < 3; i++) {
  const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=gl-egl', '--ozone-platform=headless', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  const cdp = await p.context().newCDPSession(p);
  await cdp.send('Network.enable');
  let bytes = 0;
  cdp.on('Network.loadingFinished', (e) => { bytes += e.encodedDataLength; });
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: +rtt, downloadThroughput: (+mbit * 1e6) / 8, uploadThroughput: (+mbit * 1e6) / 8 });
  const t0 = Date.now();
  await p.goto(url, { waitUntil: 'commit' });
  // Ready means drawn once; the picture is then fading in from black.
  await p.waitForFunction(() => window.lastSeen?.tale.t > 0.5, null, { polling: 30 });
  times.push(Date.now() - t0);
  if (i === 0) console.log(`${(bytes / 1e6).toFixed(2)} MB downloaded`);
  await b.close();
}
console.log(`${mbit} Mbit/s, ${rtt} ms: sea visible after ${times.map((t) => (t / 1000).toFixed(1)).join(', ')} s`);
