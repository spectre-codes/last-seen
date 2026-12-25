import './style.css';
import { TextureLoader, Vector3, type Texture } from 'three';
import sats from './data/clouds.json';
import { readCloudLayer, simulateCloud } from './gpu/cloudSim.ts';
import { cloudStats, simulateCloudCpu } from './model/cloud.ts';
import { TANK_KM } from './model/track.ts';
import { Boat } from './render/boat.ts';
import { Buoy } from './render/buoy.ts';
import { Glow, Specks, Strips, Track } from './render/marks.ts';
import { PhotoSky, SKY_NAMES, type SkyName } from './render/photo.ts';
import { QUALITY, World } from './render/world.ts';
import { solve } from './story/answer.ts';
import { Governor } from './story/governor.ts';
import { Daylight } from './story/light.ts';
import { Page } from './story/page.ts';
import { Sound } from './story/sound.ts';
import { SearchPage } from './search/page.ts';
import { Tool } from './search/tool.ts';
import { SealedPage } from './sealed/page.ts';
import { Rounds } from './sealed/scene.ts';
import { ProofPage } from './proof/page.ts';
import { Proof } from './proof/proof.ts';
import { Reveal } from './story/reveal.ts';
import { STAGES, stageAt } from './story/stages.ts';
import { Story } from './story/story.ts';

// One story is loaded at a time. The other parts of the app lie over the first one's sea.
const stage = stageAt(location.hash) ?? STAGES[0];
const { data: story } = stage;
const { case: buoy, sea } = story;
const sat = sats[stage.sky];
const base = import.meta.env.BASE_URL;
const q = new URLSearchParams(location.search);
const COLD = new Vector3(0.62, 0.84, 1.0);
const canvas = document.querySelector<HTMLCanvasElement>('#sea')!;

const probe = document.createElement('canvas').getContext('webgl2');
if (!probe?.getExtension('EXT_color_buffer_float') && !probe?.getExtension('EXT_color_buffer_half_float')) {
  const p = document.querySelector('#wait')!;
  p.className = 'plain';
  p.textContent = 'This page draws a real sea and needs WebGL2 with float textures, which this browser does not offer here. Try a current Chrome, Edge or Firefox.';
  document.querySelector('#corner')!.remove();
  throw new Error('no WebGL2');
}
const load = (f: string): Promise<Texture> => new TextureLoader().loadAsync(`${base}${f}`);
const [boatBuf, wood, stars, land, near, wide, ...skies] = await Promise.all([
  fetch(`${base}boat.bin`).then((r) => r.arrayBuffer()), load('wood.webp'), fetch(`${base}stars.bin`).then((r) => r.arrayBuffer()), fetch(`${base}land.bin`).then((r) => r.arrayBuffer()),
  load(`sky/${stage.sky}-near.webp`), load(`sky/${stage.sky}-wide.webp`), ...SKY_NAMES.map((n) => load(`sky/${n}.webp`)),
]);
const photo = new PhotoSky(Object.fromEntries(SKY_NAMES.map((n, i) => [n, skies[i]])) as Record<SkyName, Texture>);
const world = new World(canvas, sea, photo, { meta: sat, near, wide, lat0: buoy.lat0, lon0: buoy.lon0 });
const answer = solve(buoy, story.fixes as [string, number, number][]);
const boat = new Boat(boatBuf, wood, world.lighting);
world.addBoat(boat);
const float = new Buoy(world.lighting);
world.addBuoy(float);
world.setStars(stars);

const cloud = simulateCloud(world.renderer, answer.prepared, 400, 250, 20261225);
// Where the runs are and how far apart, hour by hour: 4,000 of them are enough to place the glow's grid.
const few = simulateCloudCpu(answer.prepared, 4000, 7, cloud.steps);
const stats = Array.from({ length: cloud.steps + 1 }, (_, k) => cloudStats(few, 4000, k * 8000));
const glow = new Glow(cloud, stats, (h) => ({ xy: readCloudLayer(world.renderer, cloud, h), stride: 2 }));
// Look v5 waits for a decision: ?look=5 shows it in two shots, without it the film is as it was.
const v5 = q.get('look') === '5';
const reveal = new Reveal(answer, TANK_KM, stage.under, v5);
const specks = v5 ? new Specks(cloud, world.origin, world.res, world.above.u) : null;
const line = (c: Vector3): Track => new Track(world.origin, world.res, c);
const parts = {
  world, boat, float, answer, reveal, glow, specks, daylight: new Daylight(world, new Date(buoy.t_end), buoy.lat0, buoy.lon0, stage.shiftH), stage,
  judge: line(COLD), planned: line(COLD), app: line(COLD), strips: null as unknown as Strips,
};
parts.strips = new Strips([parts.judge, parts.app]);
world.marks.add(parts.planned.mesh);
if (specks) world.marks.add(specks.mesh);

const tale = new Story(parts);
tale.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const page = new Page(tale, world, answer, { id: buoy.platform_code, basin: buoy.basin, start: buoy.t_start, end: buoy.t_end, sea, sky: sat.date, fixes: story.fixes.length, shiftH: stage.shiftH, lon: buoy.lon0, key: stage.key });
const sound = new Sound();
const proof = new Proof(world);
proof.calm = tale.calm;
const results = new ProofPage(proof);

const tool = new Tool(world, land);
tool.calm = tale.calm;
const search = new SearchPage(tool);
const rounds = new Rounds(world);
rounds.calm = tale.calm;
const sealed = new SealedPage(rounds);

// ---------------------------------------------------------------- the rooms, by the address: '' is the film
interface Room {
  /** What the picture is, for a screen reader. */
  name: string;
  enter(): void;
  leave(): void;
  step(dt: number, draw: boolean): void;
  /** After a picture was drawn: words and sound. */
  after(): void;
  skip(): void;
  tap?(e: PointerEvent): void;
  arrow?(x: number, y: number): void;
}
const film: Room = {
  name: 'The sea. In the search, drag to draw your route, or use the arrow keys.',
  enter() {}, leave() {},
  step: (dt, draw) => tale.step(dt, draw),
  after() {
    // The view may be panning under a held pointer, so keep steering between moves.
    if (tale.drawing && held) {
      const p = world.pick(...held);
      if (p) tale.steer(...p);
    }
    const s = tale.status();
    page.update(s);
    sound.update(s);
  },
  skip: () => tale.skip(),
  arrow: (x, y) => tale.nudge(x, y),
};
const rooms: Record<string, Room> = {
  proof: {
    name: 'Dark sea with one light for each of the 173 buoys. Tap a light, or use the arrow keys.',
    enter() { proof.show(true); proof.start(); },
    leave() { proof.show(false); results.leave(); },
    step: (dt, draw) => proof.step(dt, draw),
    after() { results.update(); sound.room(proof.t, proof.t > 25 && proof.t < 27.4); },
    skip: () => proof.skip(),
    tap(e) { if (proof.resting) proof.picked = proof.at(e.clientX, e.clientY); },
    arrow(x, y) { if (proof.resting) results.move(x + y); },
  },
  sealed: {
    name: 'Dark sea with one light for each sealed prediction. Tap a light, or use the arrow keys.',
    enter: () => sealed.enter(),
    leave: () => sealed.leave(),
    step: (dt, draw) => rounds.step(dt, draw),
    after() { sealed.update(); sound.room(rounds.t, false); },
    skip: () => rounds.skip(),
    tap(e) { const p = toSea(e); sealed.tap(e.clientX, e.clientY, p); },
    arrow: (x, y) => sealed.move(x + y),
  },
  search: {
    name: 'Dark sea with the way for the search boat.',
    enter() { tool.show(true); search.enter(); },
    leave() { tool.show(false); search.leave(); },
    step: (dt, draw) => tool.step(dt, draw),
    after() { search.update(); sound.room(tool.t, false); },
    skip: () => tool.skip(),
  },
};
const asked = (): Room => rooms[location.hash.match(/^#\/(\w+)/)?.[1] ?? ''] ?? film;
let room = asked();
let address = location.hash;
proof.show(false);
function enter(to: Room): void {
  room.leave();
  room = to;
  canvas.setAttribute('aria-label', room.name);
  room.enter();
}
let cutting = 0;
addEventListener('hashchange', () => {
  if (location.hash === address) return;
  address = location.hash;
  const black = document.querySelector('#cut')!;
  black.classList.add('on');
  clearTimeout(cutting);
  const next = stageAt(address);
  cutting = window.setTimeout(() => {
    // Another story is another sea: start the page again under its address.
    if (next && next !== stage) { location.reload(); return; }
    enter(asked()); cutting = window.setTimeout(() => black.classList.remove('on'), 60);
  }, 340);
});
const wanted = q.get('quality');
const governor = new Governor(world, wanted && wanted in QUALITY ? (wanted as keyof typeof QUALITY) : null);

function resize(): void {
  const w = innerWidth;
  const h = innerHeight;
  const dpr = Math.min(devicePixelRatio || 1, Math.sqrt(2_400_000 / (w * h)), 2);
  world.resize(Math.round(w * dpr), Math.round(h * dpr));
}
addEventListener('resize', resize);
resize();
parts.daylight.set(parts.daylight.morning(5), { x: 0, y: 0, alt: 2, pitch: 0 });
glow.update(world.renderer, 12);
governor.start(world.warm(tale.trial()));
if (room !== film) { const first = room; room = film; enter(first); }

// ---------------------------------------------------------------- drawing the route
let held: [number, number] | null = null;
const toSea = (e: PointerEvent): [number, number] | null => {
  const r = canvas.getBoundingClientRect();
  held = [((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2];
  return world.pick(...held);
};
// Without this, a phone treats the end of a stroke as a scroll still in motion, and the next tap on a button only stops it.
canvas.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
canvas.addEventListener('pointerdown', (e) => {
  sound.start();
  if (room !== film) { room.tap?.(e); return; }
  canvas.setPointerCapture(e.pointerId);
  tale.drawing = true;
  const p = toSea(e);
  if (p) tale.steer(...p);
});
canvas.addEventListener('pointermove', (e) => {
  if (!tale.drawing) return;
  for (const c of e.getCoalescedEvents?.() ?? [e]) {
    const p = toSea(c);
    if (p) tale.steer(...p);
  }
});
for (const n of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(n, () => { tale.drawing = false; });
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]') || (e.target as HTMLElement).closest?.('form')) return;
  const step: Record<string, [number, number]> = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
  if (step[e.key]) {
    e.preventDefault();
    sound.start();
    room.arrow?.(...step[e.key]);
  }
});

// ---------------------------------------------------------------- buttons
const mute = document.querySelector<HTMLButtonElement>('#mute')!;
mute.addEventListener('click', () => {
  sound.start();
  sound.setMuted(!sound.muted);
  mute.textContent = sound.muted ? 'Unmute' : 'Mute';
});
// Opening the sound device holds the page up for two frames the first time. Do it as the mouse button goes down, while
// the view is still, and not on the click that sends the camera up. (A finger may only start sound when it lifts.)
addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') sound.start(); }, { capture: true, once: true });
document.querySelector('#skip')!.addEventListener('click', () => { sound.start(); room.skip(); });
document.querySelector('#acts')!.addEventListener('click', () => sound.start());

// ---------------------------------------------------------------- the clock
const frame = (dt: number, draw = true): void => {
  room.step(dt, draw);
  if (draw) room.after();
};
let last = performance.now();
const tick = (now: number): void => {
  const ms = Math.max(0, now - last); // the first frame can carry a time from before the page was ready
  last = now;
  governor.frame(ms);
  frame(ms / 1000);
  requestAnimationFrame(tick);
};
// ?step hands the clock to a script, for frame-exact screenshots and recordings.
if (q.has('step')) Object.assign(window, { frame });
else requestAnimationFrame(tick);
Object.assign(window, { lastSeen: { proof, tool, rounds, tale, world, governor, answer, cloud, reveal, glow, stats, QUALITY } });
document.documentElement.dataset.ready = 'yes';
