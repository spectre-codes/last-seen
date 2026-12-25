// The first thing that runs. The poster is already on the screen; this decides who draws after it: the live sea (three.js,
// WebGL2), or, where that cannot work or gives up, the plain version with the recorded film. Never a black page.
import './style.css';

/** Why the plain version is shown. The live one hands over by loading the page again with `?plain=`, which also frees the graphics card. */
export type Why = 'none' | 'lost' | 'late' | 'slow' | 'error';
const WHYS: readonly Why[] = ['none', 'lost', 'late', 'slow', 'error'];
/** Seconds without a byte of the downloads, or from the last byte to the first picture. */
const PATIENCE_S = 6;
/** The live picture is watched for this long, and has to reach this many pictures a second. */
const WATCH_S = 3;
const LEAST_FPS = 20;

const q = new URLSearchParams(location.search);
const asked = q.get('plain') as Why | null;

function able(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    const ok = !!gl && !!(gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float'));
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return ok;
  } catch { return false; }
}

let over = false;
function giveUp(why: Why): void {
  if (over) return;
  over = true;
  const to = new URL(location.href);
  to.searchParams.set('plain', why);
  location.replace(to);
}

async function plain(why: Why): Promise<void> {
  document.documentElement.dataset.plain = why;
  (await import('./flat/main.ts')).start(why, why !== 'none' && able());
}

async function live(): Promise<void> {
  let bell = 0;
  const wind = (): void => { clearTimeout(bell); bell = window.setTimeout(() => giveUp('late'), PATIENCE_S * 1000); };
  addEventListener('ls-bytes', wind);
  addEventListener('ls-lost', () => giveUp('lost'));
  wind();
  try { await import('./main.ts'); } catch (e) { console.warn(e); giveUp('error'); return; } finally { clearTimeout(bell); removeEventListener('ls-bytes', wind); }
  // A script that holds the clock draws when it likes, so its pictures say nothing about speed.
  if (q.has('step') || q.has('record')) return;
  const times: number[] = [];
  const from = performance.now();
  let last = from;
  const look = (now: number): void => {
    // A page in the background is not drawn at all. That is not slowness: stop judging.
    if (document.hidden) return;
    times.push(now - last);
    last = now;
    if (now - from < WATCH_S * 1000) { requestAnimationFrame(look); return; }
    const mid = times.sort((a, b) => a - b)[times.length >> 1];
    if (mid > 1000 / LEAST_FPS) giveUp('slow');
  };
  requestAnimationFrame(look);
}

if (asked && WHYS.includes(asked)) void plain(asked);
else if (able()) void live();
else void plain('none');
