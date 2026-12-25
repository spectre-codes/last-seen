// The words on the page. Every number shown here is computed in answer.ts from the stored data.
import type { World } from '../render/world.ts';
import { TANK_KM, type Pt } from '../model/track.ts';
import type { Answer } from './answer.ts';
import { canPlace, type Status, type Story } from './story.ts';

interface Meta { id: string; basin: string; start: string; end: string; sea: { wave_height: number; wind_speed_ms: number; time: string } }
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const km = (n: number): string => `${n.toFixed(1)} km`;

export class Page {
  private readonly say = $<HTMLParagraphElement>('say');
  private readonly acts = $('acts');
  private readonly labels = new Map<string, { e: HTMLElement; side: number; on: boolean }>();
  private shown = '';
  private actsShown = '';
  private swap = 0;
  private actSwap = 0;
  private readonly bar = $('scale');
  private readonly tank = $('tank');

  constructor(private readonly story: Story, private readonly world: World, private readonly answer: Answer, private readonly meta: Meta) {
    this.notes();
  }

  update(s: Status): void {
    const [text, small] = this.line(s);
    if (text !== this.shown) {
      this.shown = text;
      this.say.classList.add('off');
      clearTimeout(this.swap);
      this.swap = window.setTimeout(() => {
        this.say.innerHTML = text;
        this.say.classList.toggle('small', small);
        if (text) this.say.classList.remove('off');
      }, this.say.innerHTML ? 380 : 50); // one frame at least, so the first words fade in too
    }
    this.buttons(s);
    $('skip').hidden = s.phase === 'end';
    $('sea').classList.toggle('draw', s.phase === 'plan');
    this.place(s);
    this.scale();
    this.diesel(s);
  }

  private line(s: Status): [string, boolean] {
    if (s.phase === 'opening') {
      if (s.t < 1.4) return ['', false];
      if (s.t < 4.9) return ['A boat is missing.', false];
      if (s.t < 9.0) return ['Last seen here, 24 hours ago.', false];
      return ['You have one boat and one tank of diesel.', false];
    }
    if (s.phase === 'plan') {
      if (s.plannedKm < 0.5) return ['Drag across the water. The boat follows your line until the diesel runs out.', true];
      return [`${Math.max(0, TANK_KM - s.plannedKm).toFixed(0)} km of diesel left to use. Keep drawing.`, true];
    }
    if (s.beat) return s.beat.result ? [this.verdict(s), false] : [s.beat.caption, false];
    return ['', false];
  }

  /** One line: how far it drifted, how far off the app was, who found it. */
  verdict(s: Status): string {
    const { answer: a } = this;
    const app = a.app.found ? `The app was ${km(a.missKm)} off and found it.` : `The app was ${km(a.missKm)} off and missed it.`;
    const you = s.skipped || !s.mine
      ? a.aroundLastSeen.found ? 'Searching around the last seen point finds it too.' : 'Searching around the last seen point does not.'
      : s.mine.found ? 'So did you.' : a.app.found ? 'You did not.' : 'So did you.';
    const mine = !a.app.found && s.mine && !s.skipped ? (s.mine.found ? 'You found it.' : 'You missed it too.') : you;
    return `<b>It drifted ${km(a.driftKm)}.</b> ${app} ${mine}`;
  }

  private buttons(s: Status): void {
    const want = s.phase === 'opening' && s.t > 9.6 ? 'search'
      : s.phase === 'plan' && s.plannedKm < 0.5 ? 'square'
        : s.phase === 'end' && s.t > 0.4 ? 'end' : '';
    if (want === this.actsShown) return;
    this.actsShown = want;
    clearTimeout(this.actSwap);
    // Buttons leave the way the words do: they fade, and only then are taken away.
    this.acts.classList.add('off');
    this.acts.inert = true;
    this.actSwap = window.setTimeout(() => this.setButtons(want), this.acts.childElementCount ? 380 : 0);
  }

  private setButtons(want: string): void {
    const b = (label: string, f: () => void, main = false): HTMLButtonElement => {
      const e = document.createElement('button');
      e.type = 'button';
      e.textContent = label;
      if (main) e.className = 'main';
      e.addEventListener('click', f);
      return e;
    };
    const set = want === 'search' ? [b('Search', () => this.story.search(), true)]
      : want === 'square' ? [b('Search around the last seen point', () => this.story.searchLastSeen())]
        : want === 'end' ? [b('Search again', () => this.story.again(), true), b('What is real here', () => $<HTMLDialogElement>('notes').showModal())] : [];
    this.acts.replaceChildren(...set);
    this.acts.inert = false;
    // An empty row stays hidden, so the next buttons can fade in.
    if (set.length) this.actSwap = window.setTimeout(() => this.acts.classList.remove('off'), 50);
  }

  private place(s: Status): void {
    const { answer: a, story } = this;
    const after = s.phase === 'climb' || s.phase === 'end';
    // side 1 puts the words right of the point, -1 left of it. Near the edge of the page they slide across, never jump.
    const put = (id: string, text: string, at: Pt, on: boolean, cls = '', dx = 16, dy = -9, side: 1 | -1 = 1): void => {
      let l = this.labels.get(id);
      if (!l) {
        const e = document.createElement('div');
        e.className = `label ${cls}`;
        e.style.opacity = '0';
        $('labels').append(e);
        this.labels.set(id, l = { e, side, on: false });
      }
      const { e } = l;
      const p = on ? this.world.toScreen(...at) : null;
      e.style.opacity = p ? '1' : '0';
      if (!p) { l.on = false; return; }
      if (e.textContent !== text) e.textContent = text;
      const w = e.offsetWidth;
      const room = side > 0 ? innerWidth - 8 - (p.x + dx + w) : p.x - dx - w - 8;
      const want = room < (l.on && l.side * side < 0 ? 40 : 0) ? -side : side;
      l.side = l.on ? l.side + (want - l.side) * Math.min(1, s.dt * 5) : want;
      l.on = true;
      const x = p.x + l.side * dx - w * (0.5 - 0.5 * l.side);
      e.style.transform = `translate(${x.toFixed(1)}px, ${(p.y + dy).toFixed(1)}px)`;
    };
    const b = s.beat;
    const planning = s.phase === 'plan' || (s.phase === 'run' && s.alt > 60);
    put('seen', 'Last seen', [0, 0], (planning && s.fuelKm > TANK_KM - 0.5) || (after && s.alt > 2500 && b!.app === 'waiting'), '', 10, after ? -34 : -9);
    const rising = s.phase === 'rise' || s.phase === 'climb';
    put('boat', 'Your boat', [story.boatAt.x, story.boatAt.y], rising && s.alt > 9 && s.alt < 7000, '', 22 + 500 / Math.max(s.alt, 9));
    put('fuel', `${s.fuelKm.toFixed(0)} km of diesel`, [story.boatAt.x, story.boatAt.y], planning && s.fuelKm < TANK_KM - 0.5, 'big', 20);
    const h = Math.round(b?.one ?? 0);
    const lead = story.leadAt(b?.one ?? 0);
    put('hour', `${h} ${h === 1 ? 'hour' : 'hours'}, ${Math.hypot(...lead).toFixed(0)} km`, lead, !!b && b.one > 0.5 && b.line === 0, 'big', 24, -14);
    put('buoy', 'Where it really was', a.truth, !!b && b.marker > 0.6, 'lost big', Math.min(62, 0.057 * innerHeight), 8, -1);
    put('app', "The app's search", story.appCorner, !!b && b.appKm > a.legKm + 0.5, '', 26, -40);
    put('mine', 'Your search', story.mineEdge, !!b && !s.skipped && s.alt > 20_000, '', 12, -9, -1);
  }

  private scale(): void {
    const b = this.story.scaleBar();
    const from = b && this.world.toScreen(...b.from);
    const to = b && this.world.toScreen(...b.to);
    this.bar.classList.toggle('off', !from || !to);
    if (!b || !from || !to) return;
    this.bar.style.width = `${Math.hypot(to.x - from.x, to.y - from.y).toFixed(1)}px`;
    this.bar.style.transform = `translate(${from.x.toFixed(1)}px, ${from.y.toFixed(1)}px) rotate(${Math.atan2(to.y - from.y, to.x - from.x).toFixed(4)}rad)`;
    const text = `${b.km} km`;
    if (this.bar.textContent !== text) this.bar.firstElementChild!.textContent = text;
  }

  /** The number beside the can while the app's boat spends its diesel. */
  private diesel(s: Status): void {
    const on = !!s.beat && !!this.world.inset;
    this.tank.classList.toggle('off', !on);
    if (!on) return;
    const p = canPlace(innerWidth / innerHeight);
    this.tank.style.left = `${((p.x + p.w) * 100 + 0.6).toFixed(2)}%`;
    this.tank.style.bottom = `${((p.y + p.h * 0.36) * 100).toFixed(2)}%`;
    const text = `${(TANK_KM - s.beat!.appKm).toFixed(0)} km of diesel`;
    if (this.tank.textContent !== text) this.tank.textContent = text;
  }

  private notes(): void {
    const { answer: a, meta: m } = this;
    const day = (iso: string): string => new Date(iso).toLocaleString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    const d = $<HTMLDialogElement>('notes');
    d.innerHTML = `
      <h1 id="notes-title" tabindex="-1" autofocus>What is real here</h1>
      <p>The missing boat is a stand-in for a real NOAA drifting buoy, number ${m.id}, in the ${m.basin}. We hid where it went, predicted it, spent the same fuel two ways, and then looked.</p>
      <ul>
        <li>Start and end: ${day(m.start)} to ${day(m.end)} UTC. The orange line joins ${a.fixes.length} position fixes published by NOAA.</li>
        <li>The mist is 100,000 runs of the drift model, computed in your browser from the ocean current data, with random errors sized on 55 other buoys. Each short trail is the path that run took. The pale line is the smallest area that holds half of them.</li>
        <li>Every search has ${TANK_KM} km of fuel, starting at the last seen point, and sees 2 km to each side. The app pays for its travel from the same tank.</li>
        <li>The app reaches its closest point after ${a.app.atKm.toFixed(0)} km and passes ${km(a.app.closestKm)} from the buoy. A search around the last seen point never gets closer than ${km(a.aroundLastSeen.closestKm)}.</li>
        <li>The waves are ${m.sea.wave_height} m high because the wave model says they were that evening. The Sun, Moon, Venus and stars are where they stood in that sky.</li>
      </ul>
      <h2>What is not</h2>
      <ul>
        <li>The clouds are invented. So is the boat you sit in.</li>
        <li>We moved the scene to sunset. The buoy's 24 hours ended in the early afternoon there, and the light in the search runs faster than a real boat would.</li>
        <li>The wind was light that evening, ${m.sea.wind_speed_ms.toFixed(1)} m/s, and would raise very few whitecaps. We drew more, and added short waves without changing the total height.</li>
        <li>A line you draw by hand has its corners rounded a little. The rounded line is the one that is judged.</li>
        <li>The test assumes the target holds still while you search. A real one would not.</li>
        <li>This buoy was chosen to tell the story. The model does not always do this well.</li>
      </ul>
      <p>This is a student project. It has never been tested on a real missing boat.</p>
      <p>Data: NOAA OSMC drifting buoys. Currents, waves and wind: <a href="https://open-meteo.com/" rel="noopener">Open-Meteo</a> (CC BY 4.0), currents from the MeteoFrance SMOC model. Stars: Yale Bright Star Catalogue.</p>
      <button type="button">Close</button>`;
    d.querySelector('button')!.addEventListener('click', () => d.close());
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  }
}
