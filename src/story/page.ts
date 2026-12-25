// The words on the page. Every number shown here is computed in answer.ts from the stored data.
import type { World } from '../render/world.ts';
import { TANK_KM, type Pt } from '../model/track.ts';
import { SHIFT_H } from './light.ts';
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
  private readonly num = $('num');
  private readonly tag = $('tag');
  private shown = '';
  private actsShown = '';
  private numShown = '';
  private tagShown = '';
  private swap = 0;
  private actSwap = 0;

  constructor(private readonly story: Story, private readonly world: World, private readonly answer: Answer, private readonly meta: Meta) {
    $('photo').querySelector('img')!.src = `${import.meta.env.BASE_URL}buoy-noaa.webp`;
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
    $('photo').classList.toggle('off', s.phase !== 'end' || s.t < 1.0 || s.t > 4.4);
    this.number(s);
    this.kind(s);
    this.place(s);
  }

  private line(s: Status): [string, boolean] {
    switch (s.phase) {
      case 'opening': return [s.t < 0.15 ? '' : s.t < SHOTS[1] - 0.2 ? 'A boat is missing.' : s.t < SHOTS[2] - 0.2 ? 'Last seen here, 24 hours ago.' : 'One boat. One tank of diesel. Where would you look?', false];
      case 'rise': return [s.t < 0.5 ? '' : 'You start where it was last seen.', false];
      case 'plan': return [s.plannedKm < 0.5 ? 'Drag across the water. The boat follows your line until the diesel runs out.' : 'Keep drawing until the tank is empty.', true];
      case 'run': return [s.own ? '' : s.t < 1.2 ? 'You start where it was last seen.' : 'Then wider, and wider.', false];
      case 'dead': return [s.t < 1.2 ? '' : 'Nothing. And the tank is empty.', false];
      case 'lost': return [s.t < 0.2 || s.t > 4.2 ? '' : 'Its engine stopped. The sea did not.', false];
      case 'above': return [s.beat!.caption, false];
      case 'dive': return ['', false];
      case 'end': return [s.t < 4.6 ? `This was a real NOAA buoy. The boat is a story. The drift is real.` : this.verdict(s), false];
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
    else if (s.phase === 'lost' && s.hours >= 6 || s.phase === 'above' && s.t < 0.5 && s.hours > 0) [big, under] = [s.hours >= 23.99 ? '24' : s.hours >= 12 ? '12' : '6', 'hours adrift'];
    else if (b && s.phase === 'above' && b.number === 'diesel') [big, under] = [`${(TANK_KM - b.appKm).toFixed(0)} km`, 'of diesel left'];
    else if (s.phase === 'dive' && s.t > 0.4 || s.phase === 'end' && s.t < 3.6) [big, under] = [`${this.answer.driftKm.toFixed(1)} km`, `in ${this.answer.hours.toFixed(0)} hours`];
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
    const sky = `<b>Real:</b> cloud positions, NASA, ${date(this.meta.sky, DAY)}`;
    const buoy = `<b>Real:</b> NOAA buoy ${this.meta.id}, its place and drift`;
    const story = '<b>Story:</b> the two boats';
    const b = s.beat;
    const high = s.alt > 9_000;
    // One tag at a time: the clouds while the sea is first seen from above, then whatever is new in the picture.
    const text = s.phase === 'above'
      ? s.t < 0.6 ? story : b!.marker > 0 ? buoy : b!.app !== 'waiting' ? '<b>Model:</b> the search is calculated' : b!.glow > 0.3 ? '<b>Model:</b> 100,000 runs on ocean current data' : sky
      : s.phase === 'dive' || s.phase === 'end' ? buoy : high ? sky : story;
    if (text === this.tagShown) return;
    this.tagShown = text;
    this.tag.innerHTML = text;
  }

  private buttons(s: Status): void {
    const want = s.phase === 'opening' && s.t > SHOTS[2] + 1.2 ? 'search' : s.phase === 'end' && s.t > 5.0 ? 'end' : '';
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
    put('seen', 'Last seen', [0, 0], (s.phase === 'plan' && s.plannedKm < 0.5) || (s.phase === 'above' && b!.hour > 1.2 && s.t < this.story.asksAt), 16, 14);
  }

  private notes(): void {
    const { answer: a, meta: m } = this;
    const at = (iso: string): string => date(iso, { ...DAY, hour: '2-digit', minute: '2-digit' });
    const d = $<HTMLDialogElement>('notes');
    d.innerHTML = `
      <h1 id="notes-title" tabindex="-1" autofocus>What is real here</h1>
      <p>The missing boat is a story. Its drift is not: it is the drift of a real NOAA buoy, number ${m.id}, in the ${m.basin}. We hid where it went, let the model work it out, spent the same fuel two ways, and then looked.</p>
      <h2>Real</h2>
      <ul>
        <li>The buoy's start and end: ${at(m.start)} to ${at(m.end)} UTC, ${m.fixes} positions published by NOAA.</li>
        <li>Where the clouds are: a NASA satellite picture of this sea from ${date(m.sky, DAY)}. It is a daytime picture and we show it as night. The height of the clouds, their fine shape and the light on them are ours. We opened the clouds over the drift, or some would have covered it.</li>
        <li>The Sun, Moon, Venus and stars stand where they stood over that place at the hour we play.</li>
        <li>The waves are ${m.sea.wave_height} m high because the wave model gives that for this place and morning.</li>
      </ul>
      <h2>Model</h2>
      <ul>
        <li>The glow is 100,000 runs of the drift model, computed in your browser from ocean current data for those 24 hours, with random errors sized on 55 other buoys. Where it is brighter, more runs end. Nothing else shapes it.</li>
        <li>This is a test on a day that was already past. It was not a prediction made in advance.</li>
        <li>Both searches are calculated. Nobody sailed them. Each has ${TANK_KM} km of fuel, starts at the last seen point and sees 2 km to each side. The app pays for its travel from the same tank. Water that has been looked at goes dark, and the runs that end there are taken out of the glow.</li>
        <li>The app comes within 2 km after ${a.app.reachKm?.toFixed(0) ?? 'no'} km. A search around the last seen point never gets closer than ${km(a.aroundLastSeen.closestKm)}.</li>
        <li>The test assumes the target holds still while you search. A real one would not.</li>
      </ul>
      <h2>Story</h2>
      <ul>
        <li>Both boats and the lamp. The buoy you see on the water is drawn from the general shape of such buoys. The photograph shows two real ones of that kind, not this one (<a href="https://www.climate.gov/news-features/climate-tech/doing-their-part-drifter-buoys-provide-ground-truth-climate-data" rel="noopener">NOAA Climate.gov</a>, courtesy NOAA Atlantic Oceanographic and Meteorological Laboratory).</li>
        <li>The hour. The buoy's 24 hours ended at ${date(m.end, { hour: '2-digit', minute: '2-digit' })} UTC, before dawn at that place. We play the missing boat's day ${SHIFT_H} hour later than the data and the end of the app's search about two hours later, so that both searches happen in the morning and the Sun comes up while you watch.</li>
        <li>The skies at sea level are photographs of other places, turned so that the Sun stands at its real bearing. The wind was light that morning, ${m.sea.wind_speed_ms.toFixed(1)} m/s. We drew more whitecaps than that, without changing the height of the waves.</li>
      </ul>
      <p>This buoy was chosen to tell the story. The model does not always do this well. This is a student project and has never been tested on a real missing boat.</p>
      <p>Data: NOAA OSMC drifting buoys. Currents, waves and wind: <a href="https://open-meteo.com/" rel="noopener">Open-Meteo</a> (<a href="https://creativecommons.org/licenses/by/4.0/" rel="noopener">CC BY 4.0</a>), currents from the MeteoFrance SMOC model. Stars: Yale Bright Star Catalogue. Skies: <a href="https://polyhaven.com/" rel="noopener">Poly Haven</a> (CC0). We acknowledge the use of imagery provided by services from NASA's Global Imagery Browse Services (GIBS), part of NASA's Earth Science Data and Information System (ESDIS).</p>
      <button type="button">Close</button>`;
    d.querySelector('button')!.addEventListener('click', () => d.close());
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  }
}
