// The whole app for a browser without WebGL, or with a graphics card that gave up: the poster, the recorded film, and every
// other part as plain words and 2D maps. The model, the searches and the numbers are the same code as in the live version.
import type { Why } from '../start.ts';
import { BeatPage } from '../beat/page.ts';
import { ProofPage } from '../proof/page.ts';
import { SearchPage } from '../search/page.ts';
import { SealedPage } from '../sealed/page.ts';
import { solve } from '../story/answer.ts';
import { notes } from '../story/notes.ts';
import { STAGES, stageAt } from '../story/stages.ts';
import { FlatFilm } from './film.ts';
import { FlatBeat, FlatProof, FlatRounds, FlatTool } from './scenes.ts';
import { FlatSea } from './sea.ts';
import sats from '../data/clouds.json';
import { Rooms, type Room } from '../story/rooms.ts';

/** Whether the recorded film is there: decided when the page is built. */
declare const __FILM__: boolean;
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

/** `retry`: this browser could try the live picture again. */
export async function start(why: Why, retry: boolean): Promise<void> {
  const land = await fetch(`${import.meta.env.BASE_URL}land.bin`).then((r) => r.arrayBuffer());
  const stage = stageAt(location.hash) ?? STAGES[0];
  const { case: buoy, sea: day, fixes } = stage.data;
  const answer = solve(buoy, fixes as [string, number, number][]);
  const meta = { id: buoy.platform_code, basin: buoy.basin, start: buoy.t_start, end: buoy.t_end, sea: day, sky: sats[stage.sky].date, fixes: fixes.length, shiftH: stage.shiftH, lon: buoy.lon0 };
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const canvas = $<HTMLCanvasElement>('sea');
  const sea = new FlatSea(canvas);
  const [proof, tool, rounds, beat] = [new FlatProof(sea), new FlatTool(sea, land), new FlatRounds(sea), new FlatBeat(sea)];
  proof.calm = tool.calm = rounds.calm = beat.calm = calm;
  const game = new BeatPage(beat);
  const [results, search, sealed] = [new ProofPage(proof), new SearchPage(tool), new SealedPage(rounds)];

  const dialog = $<HTMLDialogElement>('notes');
  dialog.innerHTML = notes(answer, meta);
  dialog.querySelector('button')!.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  $('mute').remove();

  const again = retry ? (): void => { const to = new URL(location.href); to.searchParams.delete('plain'); location.replace(to); } : null;
  const go = (hash: string) => (): void => { location.hash = hash; };
  const film = new FlatFilm(answer, meta, __FILM__ && stage.key === '', () => [['One buoy proves nothing. See all 173.', go('#/proof')], ['Another real buoy. Can you beat the app?', go('#/beat')], ['Plan a search', go('#/search'), true], ['What is real here', () => dialog.showModal(), true]], again);

  /** The parts that are drawn on the map show the canvas; the film shows its poster. */
  const map = (on: boolean): void => { canvas.hidden = !on; };
  const home: Room = {
    name: 'The film, as a recording.',
    enter() { map(false); film.enter(); }, leave() { film.leave(); map(true); },
    step() {}, after: () => film.update(), skip: () => film.skip(),
  };
  const rooms = new Rooms(home, {
    proof: {
      name: 'Map with one light for each of the 173 buoys. Tap a light, or use the arrow keys.',
      enter() { proof.start(); }, leave: () => results.leave(),
      step: (dt, draw) => proof.step(dt, draw), after: () => results.update(), skip: () => proof.skip(),
      tap(e) { if (proof.resting) proof.picked = proof.at(e.clientX, e.clientY); },
      arrow(x, y) { if (proof.resting) results.move(x + y); },
    },
    beat: {
      name: 'Map with moving water. Tap where you would search, or use the arrow keys and Enter.',
      enter: () => game.enter(), leave: () => game.leave(),
      step: (dt, draw) => beat.step(dt, draw), after: () => game.update(), skip: () => beat.skip(),
      tap(e) { game.tap(sea.pick(e.clientX, e.clientY)); },
      over(e) { game.over(e && e.pointerType === 'mouse' ? sea.pick(e.clientX, e.clientY) : null); },
      arrow: (x, y) => game.arrow(x, y), press: () => game.press(),
    },
    sealed: {
      name: 'Map with one light for each sealed prediction. Tap a light, or use the arrow keys.',
      enter: () => sealed.enter(), leave: () => sealed.leave(),
      step(dt, draw) { rounds.step(dt, draw); }, after: () => sealed.update(), skip: () => rounds.skip(),
      tap(e) { sealed.tap(e.clientX, e.clientY, sea.pick(e.clientX, e.clientY)); },
      arrow: (x, y) => sealed.move(x + y),
    },
    search: {
      name: 'Map with the way for the search boat.',
      enter: () => search.enter(), leave: () => search.leave(),
      step: (dt, draw) => tool.step(dt, draw), after: () => search.update(), skip: () => tool.skip(),
      tap(e) { search.tap(sea.pick(e.clientX, e.clientY)); },
    },
  }, canvas, stage);

  canvas.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
  canvas.addEventListener('pointerdown', (e) => rooms.now.tap?.(e));
  canvas.addEventListener('pointermove', (e) => rooms.now.over?.(e));
  canvas.addEventListener('pointerleave', () => rooms.now.over?.(null));
  rooms.keys(() => {});
  $('skip').addEventListener('click', () => rooms.now.skip());

  const frame = (dt: number, draw = true): void => { rooms.now.step(dt, draw); if (draw) rooms.now.after(); };
  let last = performance.now();
  const tick = (now: number): void => { frame(Math.min(0.1, Math.max(0, now - last) / 1000)); last = now; requestAnimationFrame(tick); };
  if (new URLSearchParams(location.search).has('step')) Object.assign(window, { frame }); else requestAnimationFrame(tick);
  frame(0);
  Object.assign(window, { lastSeen: { proof, tool, rounds, beat, game, film, answer, why } });
  document.documentElement.dataset.ready = 'yes';
}
