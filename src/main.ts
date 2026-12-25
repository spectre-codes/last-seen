import './style.css';
import { TextureLoader, Vector3, type Texture } from 'three';
import story from './data/story-7810887.json';
import sats from './data/clouds.json';
import { readCloudLayer, simulateCloud } from './gpu/cloudSim.ts';
import { cloudStats, simulateCloudCpu } from './model/cloud.ts';
import { densestRegion } from './model/region.ts';
import { TANK_KM } from './model/track.ts';
import { Boat } from './render/boat.ts';
import { Buoy } from './render/buoy.ts';
import { Beacon, FewRuns, Glow, Strips, Track } from './render/marks.ts';
import { PhotoSky, SKY_NAMES, type SkyName } from './render/photo.ts';
import { QUALITY, World } from './render/world.ts';
import { solve } from './story/answer.ts';
import { Governor } from './story/governor.ts';
import { AMBER, Evening } from './story/light.ts';
import { Page } from './story/page.ts';
import { Sound } from './story/sound.ts';
import { Reveal } from './story/reveal.ts';
import { Story } from './story/story.ts';

const { case: buoy, sea } = story;
const sat = sats.indian;
const base = import.meta.env.BASE_URL;
const q = new URLSearchParams(location.search);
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
const [boatBuf, wood, stars, near, wide, ...skies] = await Promise.all([
  fetch(`${base}boat.bin`).then((r) => r.arrayBuffer()), load('wood.webp'), fetch(`${base}stars.bin`).then((r) => r.arrayBuffer()),
  load('sky/indian-near.webp'), load('sky/indian-wide.webp'), ...SKY_NAMES.map((n) => load(`sky/${n}.webp`)),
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
/** The smallest area holding half of the runs, worked out from their final positions. */
const region = densestRegion(readCloudLayer(world.renderer, cloud, cloud.steps));
// Where the runs are and how far apart, hour by hour: 4,000 of them are enough to place the glow's grid.
const few = simulateCloudCpu(answer.prepared, 4000, 7, cloud.steps);
const glow = new Glow(cloud, Array.from({ length: cloud.steps + 1 }, (_, k) => cloudStats(few, 4000, k * 8000)));
const reveal = new Reveal(answer, TANK_KM);
const COLD = new Vector3(0.80, 0.94, 1.0);
const line = (c: Vector3, order?: number): Track => new Track(world.origin, world.res, c, order);
const light = (c: Vector3): Beacon => new Beacon(world.origin, c);
const parts = {
  world, boat, float, answer, reveal, glow, evening: new Evening(world, sea.time, buoy.lat0, buoy.lon0),
  judge: line(COLD), planned: line(new Vector3(0.50, 0.62, 0.70), 11), app: line(new Vector3(0.90, 1.0, 1.0), 13),
  lead: line(new Vector3(0.62, 0.86, 0.90), 12), half: line(new Vector3(0.62, 1.0, 0.94), 12),
  few: new FewRuns(cloud, 3, world.origin, world.res, new Vector3(0.55, 0.95, 0.90)), strips: null as unknown as Strips,
  boatLight: light(COLD), lastSeen: light(COLD), appLight: light(new Vector3(0.92, 1.0, 1.0)), lamp: light(AMBER), buoy: light(AMBER),
};
parts.half.set(region.outline);
parts.strips = new Strips([parts.judge, parts.app], [answer.predicted[0] / 2, answer.predicted[1] / 2]);
world.seaU.uChart.value = parts.strips.rt.texture;
world.seaU.uGlow.value = glow.rt.texture;
world.marks.add(parts.few.group, ...[parts.judge, parts.planned, parts.app, parts.lead, parts.half, parts.boatLight, parts.lastSeen, parts.lamp, parts.buoy, parts.appLight].map((m) => m.mesh));

const tale = new Story(parts);
tale.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const page = new Page(tale, world, answer, { id: buoy.platform_code, basin: buoy.basin, start: buoy.t_start, end: buoy.t_end, sea, sky: sat.date, fixes: story.fixes.length });
const sound = new Sound();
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
parts.evening.set(parts.evening.date(5), { x: 0, y: 0, alt: 2, pitch: 0 });
glow.update(world.renderer, 12);
world.warm({ x: 0, y: 0, alt: 2, heading: 284 * (Math.PI / 180), pitch: -0.1, roll: 0, fov: 54 });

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
  if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
  const step: Record<string, [number, number]> = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
  if (step[e.key]) {
    e.preventDefault();
    sound.start();
    tale.nudge(...step[e.key]);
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
document.querySelector('#skip')!.addEventListener('click', () => { sound.start(); tale.skip(); });
document.querySelector('#acts')!.addEventListener('click', () => sound.start());

// ---------------------------------------------------------------- the clock
const frame = (dt: number, draw = true): void => {
  tale.step(dt, draw);
  if (!draw) return;
  // The view may be panning under a held pointer, so keep steering between moves.
  if (tale.drawing && held) {
    const p = world.pick(...held);
    if (p) tale.steer(...p);
  }
  const s = tale.status();
  page.update(s);
  sound.update(s);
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
Object.assign(window, { lastSeen: { tale, world, governor, answer, cloud, region, reveal, glow, QUALITY } });
document.documentElement.dataset.ready = 'yes';
