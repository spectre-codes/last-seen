import './style.css';
import { TextureLoader, Vector3 } from 'three';
import story from './data/story-5501724.json';
import { readCloudLayer, simulateCloud } from './gpu/cloudSim.ts';
import { densestRegion } from './model/region.ts';
import { TANK_KM } from './model/track.ts';
import { Boat } from './render/boat.ts';
import { Beacon, FewRuns, Particles, Strips, Track } from './render/marks.ts';
import { QUALITY, World } from './render/world.ts';
import { solve } from './story/answer.ts';
import { Governor } from './story/governor.ts';
import { AMBER, Evening } from './story/light.ts';
import { Page } from './story/page.ts';
import { Sound } from './story/sound.ts';
import { Reveal, type Telling } from './story/reveal.ts';
import { Story } from './story/story.ts';

const { case: buoy, sea } = story;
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
const [boatBuf, wood, stars] = await Promise.all([
  fetch(`${base}boat.bin`).then((r) => r.arrayBuffer()),
  new TextureLoader().loadAsync(`${base}wood.webp`),
  fetch(`${base}stars.bin`).then((r) => r.arrayBuffer()),
]);
const world = new World(canvas, sea);
const answer = solve(buoy, story.fixes as [string, number, number][]);
const boat = new Boat(boatBuf, wood, world.lighting);
world.addBoat(boat);
world.setStars(stars);

const cloud = simulateCloud(world.renderer, answer.prepared, 400, 250, 20261225);
/** The smallest area holding half of the runs, worked out from their final positions. */
const region = densestRegion(readCloudLayer(world.renderer, cloud, cloud.steps));
const reveal = new Reveal(answer, (q.get('telling') as Telling | null) ?? 'clock', TANK_KM);
const SEAGREEN = new Vector3(0.62, 1.0, 0.86);
const line = (c: Vector3, order?: number): Track => new Track(world.origin, world.res, c, order);
const parts = {
  world, boat, answer, evening: new Evening(world, sea.time, buoy.lat0, buoy.lon0),
  judge: line(new Vector3(0.80, 0.92, 1.0)), planned: line(new Vector3(0.55, 0.68, 0.76), 11),
  app: line(new Vector3(0.92, 1.0, 1.0), 13), real: line(AMBER, 14),
  lead: line(SEAGREEN, 12), half: line(new Vector3(0.70, 1.0, 0.92), 12), few: new FewRuns(cloud, reveal.few, world.origin, world.res, SEAGREEN), reveal,
  particles: new Particles(cloud, world.origin, world.cloudMap), strips: null as unknown as Strips,
  boatLight: new Beacon(world.origin, new Vector3(1.0, 0.84, 0.60)), lastSeen: new Beacon(world.origin, AMBER), buoy: new Beacon(world.origin, AMBER),
  leadLight: new Beacon(world.origin, SEAGREEN), appLight: new Beacon(world.origin, new Vector3(0.95, 1.0, 1.0)),
};
parts.half.set(region.outline);
parts.strips = new Strips([parts.judge, parts.app]);
world.seaU.uChart.value = parts.strips.rt.texture;
world.marks.add(parts.few.group, ...[parts.particles, parts.judge, parts.planned, parts.app, parts.real, parts.lead, parts.half, parts.boatLight, parts.lastSeen, parts.buoy, parts.leadLight, parts.appLight].map((m) => m.mesh));

const tale = new Story(parts);
tale.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const page = new Page(tale, world, answer, { id: buoy.platform_code, basin: buoy.basin, start: buoy.t_start, end: buoy.t_end, sea });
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
world.warm({ x: 0, y: 0, alt: 2, heading: 284 * (Math.PI / 180), pitch: -0.1, roll: 0, fov: 54 });
// The runs are counted in a picture of their own, so their shaders are readied here and not at the moment they appear.
parts.particles.mesh.visible = true;
parts.particles.update(world.renderer, world.camera, 64, 64);
parts.particles.mesh.visible = false;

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
world.clouds.uniforms.uCloudAmount.value.set(0.55, 0.9, 1, 1);
Object.assign(window, { lastSeen: { tale, world, governor, answer, cloud, region, reveal, QUALITY } });
document.documentElement.dataset.ready = 'yes';
