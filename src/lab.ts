// Development page for looking at single frames: node scripts/shot.mjs. Not part of the build.
import story from './data/story-7810887.json';
import sats from './data/clouds.json';
import { TextureLoader, Vector3, type Texture } from 'three';
import type { AboveLight } from './render/above.ts';
import { Boat } from './render/boat.ts';
import { PhotoSky, SKY_NAMES, type SkyName } from './render/photo.ts';
import { QUALITY, World, type View } from './render/world.ts';
import { heavens, whenSunAt } from './story/ephemeris.ts';

const { case: c, sea } = story;
const load = (f: string): Promise<Texture> => new TextureLoader().loadAsync(`${import.meta.env.BASE_URL}sky/${f}.webp`);
const [near, wide, ...skies] = await Promise.all(['indian-near', 'indian-wide', ...SKY_NAMES].map(load));
const photo = new PhotoSky(Object.fromEntries(SKY_NAMES.map((n, i) => [n, skies[i]])) as Record<SkyName, Texture>);
const world = new World(document.querySelector('canvas')!, sea, photo, { meta: sats.indian, near, wide, lat0: c.lat0, lon0: c.lon0 });
world.setStars(await (await fetch(`${import.meta.env.BASE_URL}stars.bin`)).arrayBuffer());
const boat = new Boat(await (await fetch(`${import.meta.env.BASE_URL}boat.bin`)).arrayBuffer(), await new TextureLoader().loadAsync(`${import.meta.env.BASE_URL}wood.webp`), world.lighting);
world.addBoat(boat);
world.resize(innerWidth, innerHeight);
const rad = Math.PI / 180;
const DARK: AboveLight = { glow: 0, lamp: [0, 0], lampI: 0, boat: [0, 0], boatI: 0, own: 0, pool: [0, 0], cut: [0, 0], dawn: 0, sunrise: 0, gap: [0, 0, 0, 0], gapSize: [0, 0] };
const NONE = { x: 0, y: 0, gain: 0, size: 1 };
export interface LabShot extends Partial<View> { sun: number; exp: number; t?: number; frames?: number; fuel?: number; lamp?: number; wake?: number; bh?: number; eye?: [number, number, number] }
Object.assign(window, {
  world,
  shot: (s: LabShot): string => {
    world.setHeavens(heavens(whenSunAt(s.sun, new Date(sea.time.replace('Z', ':00Z').replace(':00:00Z', ':00Z')), c.lat0, c.lon0), c.lat0, c.lon0));
    const v: View = { x: s.x ?? 0, y: s.y ?? 0, alt: s.alt ?? 2.2, heading: (s.heading ?? 284) * rad, pitch: (s.pitch ?? 2) * rad, roll: (s.roll ?? 0) * rad, fov: s.fov ?? 50 };
    world.exposure = s.exp;
    boat.heading = (s.bh ?? 284) * rad;
    boat.fuel = s.fuel ?? 1;
    boat.u.uLamp.value = s.lamp ?? 0;
    world.seaU.uWake.value = s.wake ?? 0.25;
    for (let i = 0; i < (s.frames ?? 14); i++) {
      boat.float(world.ocean, (s.t ?? 100) + i / 60);
      if (s.eye) {
        const m = boat.place(new Vector3());
        const e = new Vector3(...s.eye).applyMatrix4(m);
        v.x = e.x / 1000;
        v.y = -e.z / 1000;
        v.alt = e.y;
      }
      world.look(v);
      world.render({ low: v, high: v, light: DARK, mix: 0, points: [NONE, NONE] }, (s.t ?? 100) + i / 60);
    }
    return s.frames ? '' : `Hs rendered ${world.ocean.renderedHs(world.renderer).toFixed(3)} wanted ${world.ocean.spectrum.hs.toFixed(3)}`;
  },
});
Object.assign(window, {
  // Milliseconds per frame, waiting for the GPU each time.
  bench: (s: LabShot, n = 40): number => {
    const w = window as unknown as { shot(q: LabShot): string };
    const gl = world.renderer.getContext();
    const px = new Uint8Array(4);
    const wait = (): void => { world.renderer.setRenderTarget(null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };
    w.shot({ ...s, frames: 6 });
    wait();
    const t = performance.now();
    w.shot({ ...s, frames: n, t: 200 });
    wait();
    return (performance.now() - t) / n;
  },
  parts: async (s: LabShot): Promise<string> => {
    const w = window as unknown as { shot(q: LabShot): string };
    world.timer.on = true;
    for (let i = 0; i < 60; i++) { w.shot({ ...s, frames: 1, t: 100 + i / 60 }); await new Promise((r) => requestAnimationFrame(r)); }
    world.timer.on = false;
    return [...world.timer.ms].map(([k, v]) => `${k} ${v.toFixed(2)}`).join('  ');
  },
  quality: (q: keyof typeof QUALITY): void => world.setQuality(QUALITY[q]),
});
document.title = 'ready';
