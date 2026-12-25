// The words on the page. Every number shown here is computed in answer.ts from the stored data.
import type { World } from '../render/world.ts';
import { TANK_KM, type Pt } from '../model/track.ts';
import type { Answer } from './answer.ts';
import { SHOTS, type Status, type Story } from './story.ts';

interface Meta { id: string; basin: string; start: string; end: string; sky: string; fixes: number; sea: { wave_height: number; wind_speed_ms: number; time: string } }
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
/** A number and its unit never part at the end of a line. */
const km = (n: number): string => `<i>${n.toFixed(1)} km</i>`;
const date = (iso: string, o: Intl.DateTimeFormatOptions): string => new Date(iso).toLocaleString('en-GB', { timeZone: 'UTC', ...o });
const DAY = { day: 'numeric', month: 'long', year: 'numeric' } as const;

export class Page {
  private readonly say = $<HTMLParagraphElement>('say');
  private readonly acts = $('acts');
  private readonly labels = new Map<string, { e: HTMLElement; side: number; on: boolean }>();
  private readonly bar = $('scale');
  private readonly num = $('num');
  private readonly tag = $('tag');
  private shown = '';
  private actsShown = '';
  private numShown = '';
  private tagShown = '';
  private swap = 0;
  private actSwap = 0;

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
      }, this.say.innerHTML && s.phase !== 'dead' ? 240 : 30); // one frame at least, so the first words fade in too
    }
    this.buttons(s);
    $('skip').hidden = s.phase === 'end';
    $('sea').classList.toggle('draw', s.phase === 'plan');
    $('title').classList.toggle('off', s.phase !== 'opening');
    this.number(s);
    this.kind(s);
    this.place(s);
    this.scale();
  }

  private line(s: Status): [string, boolean] {
    switch (s.phase) {
      case 'opening': return [s.t < 0.15 ? '' : s.t < SHOTS[1] - 0.2 ? 'A boat is missing.' : s.t < SHOTS[2] - 0.2 ? 'Last seen here, 24 hours ago.' : 'One boat. One tank of diesel. Where would you look?', false];
      case 'rise': return [s.t < 0.5 ? '' : 'You start where it was last seen.', false];
      case 'plan': return [s.plannedKm < 0.5 ? 'Drag across the water. The boat follows your line until the diesel runs out.' : 'Keep drawing until the tank is empty.', true];
      case 'run': return [s.own ? '' : s.t < 1.2 ? 'You start where it was last seen.' : 'Then wider, and wider.', false];
      case 'dead': return [s.t < 1.2 ? '' : 'Nothing. And the tank is empty.', false];
      case 'lost': return [s.t < 0.2 || s.t > 4.6 ? '' : 'Its engine stopped. The sea did not.', false];
      case 'above': return [s.beat!.caption, false];
      case 'dive': return ['', false];
      case 'end': return [s.t < 4.2 ? `This was a real NOAA buoy. The boat is a story. The drift is real.` : this.verdict(s), false];
    }
  }

  /** How far it drifted, how far off the app was, who found it, and where that comes from. */
  verdict(s: Status): string {
    const { answer: a, meta: m } = this;
    const app = `The app was ${km(a.missKm)} off and ${a.app.found ? 'found' : 'missed'} it.`;
    const other = s.own && s.mine
      ? s.mine.found ? 'You found it.' : a.app.found ? 'You did not.' : 'You missed it too.'
      : a.aroundLastSeen.found ? 'A search where it was last seen finds it too.' : 'A search where it was last seen does not.';
    return `It drifted <b>${a.driftKm.toFixed(1)} km</b>. ${app} ${other}<small>NOAA buoy ${m.id}, ${this.span()}</small>`;
  }

  private span(): string {
    const { start, end } = this.meta;
    const same = date(start, { month: 'long', year: 'numeric' }) === date(end, { month: 'long', year: 'numeric' });
    return `${date(start, same ? { day: 'numeric' } : DAY)} to ${date(end, DAY)}`;
  }

  /** One large number at a time, always in the same place. */
  private number(s: Status): void {
    const b = s.beat;
    let [big, under] = ['', ''];
    if ((s.phase === 'rise' && s.t > 3.4) || s.phase === 'run' || (s.phase === 'plan' && s.plannedKm > 0.5)) [big, under] = [`${Math.max(0, s.fuelKm).toFixed(0)} km`, 'of diesel left'];
    else if (s.phase === 'dead' && s.t < 3.6) [big, under] = ['0 km', 'of diesel left'];
    else if (s.phase === 'lost' && s.hours >= 6 && s.t < 13.2) [big, under] = [s.hours >= 23.99 ? '24' : s.hours >= 12 ? '12' : '6', 'hours adrift'];
    else if (b && s.phase === 'above' && b.number === 'diesel') [big, under] = [`${(TANK_KM - b.appKm).toFixed(0)} km`, 'of diesel left'];
    else if (b && s.phase === 'above' && b.number === 'drift' || s.phase === 'dive') [big, under] = [`${this.answer.driftKm.toFixed(1)} km`, `in ${this.answer.hours.toFixed(0)} hours`];
    const key = `${big}|${under}`;
    if (key === this.numShown) return;
    this.numShown = key;
    this.num.classList.toggle('off', !big);
    if (!big) return;
    this.num.children[0].textContent = big;
    this.num.children[1].textContent = under;
  }

  /** What in this shot is real, what is the model, what is story. */
  private kind(s: Status): void {
    const sky = `<b>Real:</b> NASA satellite picture, ${date(this.meta.sky, DAY)}`;
    const buoy = `<b>Real:</b> NOAA buoy ${this.meta.id}`;
    const story = '<b>Story:</b> the two boats and the people';
    const b = s.beat;
    const high = s.alt > 9_000;
    const lines = s.phase === 'above'
      ? s.t < 0.5 ? [story] : b!.marker > 0 ? [buoy, sky] : b!.app !== 'waiting' ? ["<b>Model:</b> the search boat's route", sky] : ['<b>Model:</b> 100,000 runs on ocean current data', sky]
      : s.phase === 'dive' ? (high ? [buoy, sky] : [buoy]) : s.phase === 'end' ? [`${buoy}, its place and drift`]
        : (s.phase === 'rise' || s.phase === 'run' || s.phase === 'plan') && high ? ["<b>Model:</b> the search boat's route", sky] : [story];
    const text = lines.join('\n');
    if (text === this.tagShown) return;
    this.tagShown = text;
    this.tag.innerHTML = text;
  }

  private buttons(s: Status): void {
    const want = s.phase === 'opening' && s.t > SHOTS[2] + 1.2 ? 'search' : s.phase === 'end' && s.t > 4.6 ? 'end' : '';
    if (want === this.actsShown) return;
    this.actsShown = want;
    clearTimeout(this.actSwap);
    // Buttons leave the way the words do: they fade, and only then are taken away.
    this.acts.classList.add('off');
    this.acts.inert = true;
    this.actSwap = window.setTimeout(() => this.setButtons(want), this.acts.childElementCount ? 300 : 0);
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
    const set = want === 'search' ? [b('Where it was last seen', () => this.story.search(), true)]
      : want === 'end' ? [b('Draw your own search', () => this.story.again(), true), b('What is real here', () => $<HTMLDialogElement>('notes').showModal())] : [];
    this.acts.replaceChildren(...set);
    this.acts.inert = false;
    // An empty row stays hidden, so the next buttons can fade in.
    if (set.length) this.actSwap = window.setTimeout(() => this.acts.classList.remove('off'), 50);
  }

  private place(s: Status): void {
    const b = s.beat;
    // side 1 puts the words right of the point, -1 left of it. Near the edge of the page they slide across, never jump.
    const put = (id: string, text: string, at: Pt, on: boolean, dx = 16, dy = -9, side: 1 | -1 = 1): void => {
      let l = this.labels.get(id);
      if (!l) {
        const e = document.createElement('div');
        e.className = 'label';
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
    put('seen', 'Last seen', [0, 0], (s.phase === 'plan' && s.plannedKm < 0.5) || (s.phase === 'above' && s.t > 1.5 && b!.hour < this.answer.hours - 0.1), 16, 14);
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

  private notes(): void {
    const { answer: a, meta: m } = this;
    const at = (iso: string): string => date(iso, { ...DAY, hour: '2-digit', minute: '2-digit' });
    const d = $<HTMLDialogElement>('notes');
    d.innerHTML = `
      <h1 id="notes-title" tabindex="-1" autofocus>What is real here</h1>
      <p>The missing boat is a story. Its drift is not: it is the drift of a real NOAA buoy, number ${m.id}, in the ${m.basin}. We hid where it went, predicted it, spent the same fuel two ways, and then looked.</p>
      <h2>Real</h2>
      <ul>
        <li>The buoy's start and end: ${at(m.start)} to ${at(m.end)} UTC, ${m.fixes} positions published by NOAA.</li>
        <li>The clouds from above: a NASA satellite picture of this sea from ${date(m.sky, DAY)}. It was taken in daytime, not at the exact hour. We added height, shadows, fine detail and our own light, and thinned the clouds over the drift so that you can see the water.</li>
        <li>The Sun, Moon, Venus and stars stand where they stood over that place.</li>
        <li>The waves are ${m.sea.wave_height} m high because the wave model says they were that evening.</li>
      </ul>
      <h2>Model</h2>
      <ul>
        <li>The glow is 100,000 runs of the drift model, computed in your browser from ocean current data, with random errors sized on 55 other buoys. It is brighter where more runs end. The line is the smallest area that holds half of them.</li>
        <li>Both searches are calculated. Nobody sailed them. Each has ${TANK_KM} km of fuel, starts at the last seen point and sees 2 km to each side. The app pays for its travel from the same tank.</li>
        <li>The app comes within 2 km after ${a.app.reachKm?.toFixed(0) ?? 'no'} km. A search around the last seen point never gets closer than ${km(a.aroundLastSeen.closestKm)}.</li>
        <li>The test assumes the target holds still while you search. A real one would not.</li>
      </ul>
      <h2>Story</h2>
      <ul>
        <li>Both boats, the lamp and the people. The buoy you see at the end is drawn from the general shape of such buoys.</li>
        <li>The hours. The buoy's day ran from midnight to midnight UTC. We play it from one evening to the next, so that you see a night pass.</li>
        <li>The skies at sea level are photographs of other places, turned so that the Sun stands at its real bearing. The wind was light that evening, ${m.sea.wind_speed_ms.toFixed(1)} m/s. We drew more whitecaps than that, without changing the height of the waves.</li>
      </ul>
      <p>This buoy was chosen to tell the story. The model does not always do this well. This is a student project and has never been tested on a real missing boat.</p>
      <p>Data: NOAA OSMC drifting buoys. Currents, waves and wind: <a href="https://open-meteo.com/" rel="noopener">Open-Meteo</a> (CC BY 4.0), currents from the MeteoFrance SMOC model. Stars: Yale Bright Star Catalogue. Skies: <a href="https://polyhaven.com/" rel="noopener">Poly Haven</a> (CC0). We acknowledge the use of imagery provided by services from NASA's Global Imagery Browse Services (GIBS), part of NASA's Earth Science Data and Information System (ESDIS).</p>
      <button type="button">Close</button>`;
    d.querySelector('button')!.addEventListener('click', () => d.close());
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  }
}
