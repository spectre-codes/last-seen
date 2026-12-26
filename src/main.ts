// The live version: the sea drawn with three.js. start.ts has made sure that this browser can draw it.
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
import { BeatPage } from './beat/page.ts';
import { Beat } from './beat/scene.ts';
import { ProofPage } from './proof/page.ts';
import { Proof } from './proof/proof.ts';
import { PRESSED_S } from './flat/film.ts';
import { Reveal } from './story/reveal.ts';
import { STAGES, stageAt } from './story/stages.ts';
import { Rooms, type Room } from './story/rooms.ts';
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
// ?record=1 plays the film without a click and hides the cursor, the buttons and the hints.
const recording = q.has('record');
document.body.classList.toggle('record', recording);

/** Fetches a file and says so with every piece that arrives: start.ts waits as long as something does. */
async function bytes(f: string): Promise<Blob> {
  const r = await fetch(`${base}${f}`);
  if (!r.ok || !r.body) throw new Error(`${f}: ${r.status}`);
  const parts: Uint8Array<ArrayBuffer>[] = [];
  for (const reader = r.body.getReader(); ;) {
    const { done, value } = await reader.read();
    dispatchEvent(new Event('ls-bytes'));
    if (done) return new Blob(parts);
    parts.push(value);
  }
}
const raw = async (f: string): Promise<ArrayBuffer> => (await bytes(f)).arrayBuffer();
async function load(f: string): Promise<Texture> {
  const url = URL.createObjectURL(await bytes(f));
  try { return await new TextureLoader().loadAsync(url); } finally { URL.revokeObjectURL(url); }
}
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); dispatchEvent(new Event('ls-lost')); });
const [boatBuf, wood, stars, land, near, wide, ...skies] = await Promise.all([
  raw('boat.bin'), load('wood.webp'), raw('stars.bin'), raw('land.bin'),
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
const reveal = new Reveal(answer, TANK_KM, stage.under);
const specks = new Specks(cloud, world.origin, world.res, world.above.u);
const line = (c: Vector3): Track => new Track(world.origin, world.res, c);
const parts = {
  world, boat, float, answer, reveal, glow, specks, daylight: new Daylight(world, new Date(buoy.t_end), buoy.lat0, buoy.lon0, stage.shiftH), stage,
  judge: line(COLD), planned: line(COLD), app: line(COLD), strips: null as unknown as Strips,
};
parts.strips = new Strips([parts.judge, parts.app]);
world.marks.add(parts.planned.mesh);
world.marks.add(specks.mesh);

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
const beat = new Beat(world, { daylight: parts.daylight, float, boat, second: () => new Boat(boatBuf, wood, world.lighting), beside: stage.beside });
beat.calm = tale.calm;
const game = new BeatPage(beat);

// ---------------------------------------------------------------- the rooms, by the address: '' is the film
const film: Room = {
  name: 'The sea. In the search, drag to draw your route, or use the arrow keys.',
  enter() {}, leave: () => page.leave(),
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
    // Recording: nobody clicks, so the story presses its own first button.
    if (recording && tale.phase === 'opening' && tale.t > PRESSED_S) { sound.start(); tale.search(); }
  },
  skip: () => tale.skip(),
  arrow: (x, y) => tale.nudge(x, y),
};
const others: Record<string, Room> = {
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
  beat: {
    name: 'The sea at sunrise with a drifting boat. Tap the water where you would search, or use the arrow keys and Enter.',
    enter() { beat.show(true); game.enter(); },
    leave() { beat.show(false); game.leave(); },
    step: (dt, draw) => beat.step(dt, draw),
    after() { game.update(); sound.room(beat.t, false); },
    skip: () => beat.skip(),
    tap(e) { game.tap(beat.sea(toSea(e))); },
    over(e) { game.over(e && e.pointerType === 'mouse' ? beat.sea(toSea(e)) : null); },
    arrow: (x, y) => game.arrow(x, y),
    press: () => game.press(),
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
    tap(e) { search.tap(toSea(e)); },
  },
};
proof.show(false);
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
specks.count(world.renderer, world.camera).catch(() => {}); // so that its shader is ready before the film needs it
governor.start(world.warm(tale.trial()));
const rooms = new Rooms(film, others, canvas, stage);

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
  if (rooms.now !== film) { rooms.now.tap?.(e); return; }
  canvas.setPointerCapture(e.pointerId);
  tale.drawing = true;
  const p = toSea(e);
  if (p) tale.steer(...p);
});
canvas.addEventListener('pointerleave', () => rooms.now.over?.(null));
canvas.addEventListener('pointermove', (e) => {
  if (rooms.now !== film) { rooms.now.over?.(e); return; }
  if (!tale.drawing) return;
  for (const c of e.getCoalescedEvents?.() ?? [e]) {
    const p = toSea(c);
    if (p) tale.steer(...p);
  }
});
for (const n of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(n, () => { tale.drawing = false; });
rooms.keys(() => sound.start());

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
document.querySelector('#skip')!.addEventListener('click', () => { sound.start(); rooms.now.skip(); });
document.querySelector('#acts')!.addEventListener('click', () => sound.start());

// ---------------------------------------------------------------- the clock
const frame = (dt: number, draw = true): void => {
  rooms.now.step(dt, draw);
  if (draw) rooms.now.after();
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
Object.assign(window, { lastSeen: { proof, tool, rounds, beat, game, tale, world, governor, answer, cloud, reveal, glow, specks, stats, QUALITY } });
document.documentElement.dataset.ready = 'yes';
