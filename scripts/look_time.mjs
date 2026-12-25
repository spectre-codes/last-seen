// GPU time of the look test (../look_v3) at three moments. Usage: node scripts/look_time.mjs [cloud size 0.6]
import { chromium } from '@playwright/test';
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=gl-egl', '--ozone-platform=headless', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
const c = process.argv[2] ?? '0.6';
await p.goto(`file:///home/war-daddy/Projects/GenHacks/look_v3/LAST_SEEN_look_test_v3.html?t=10&c=${c}`);
await p.waitForFunction(() => window.__ready === 1, null, { timeout: 60000 });
console.log(await p.evaluate(async () => {
  const T = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const i = gl.getExtension('WEBGL_debug_renderer_info');
  const out = [gl.getParameter(i.UNMASKED_RENDERER_WEBGL), `${cv.width}x${cv.height}`];
  for (const t of [10, 21, 43]) {
    const ms = [];
    for (let n = 0; n < 40; n++) {
      const q = gl.createQuery();
      gl.beginQuery(T.TIME_ELAPSED_EXT, q); frame(t + n / 60); gl.endQuery(T.TIME_ELAPSED_EXT);
      while (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) await new Promise((r) => requestAnimationFrame(r));
      if (n > 9) ms.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
    }
    ms.sort((a, b) => a - b);
    out.push(`t=${t}: median ${ms[ms.length >> 1].toFixed(1)} ms, slowest ${ms.at(-1).toFixed(1)}`);
  }
  return out.join('\n');
}));
await b.close();
