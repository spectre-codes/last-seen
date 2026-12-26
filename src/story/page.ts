// The words on the page. Every number shown here is computed in answer.ts from the stored data.
import type { World } from '../render/world.ts';
import { TANK_KM, type Pt } from '../model/track.ts';
import { checked } from '../proof/big.ts';
import { beside, boxOf, type Box } from '../search/room.ts';
import type { Answer } from './answer.ts';
import { SHOTS, type Status, type Story } from './story.ts';
import { notes } from './notes.ts';
import { STAGES } from './stages.ts';
import { verdict } from './verdict.ts';
import { ASK, words, type Act } from './words.ts';

interface Meta { id: string; basin: string; start: string; end: string; sky: string; fixes: number; shiftH: number; lon: number; key: string; sea: { wave_height: number; wind_speed_ms: number; time: string } }
const RUNS = '100,000';
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const date = (iso: string, o: Intl.DateTimeFormatOptions): string => new Date(iso).toLocaleString('en-GB', { timeZone: 'UTC', ...o });
const DAY = { day: 'numeric', month: 'long', year: 'numeric' } as const;

export class Page {
  private readonly labels = new Map<string, { e: HTMLElement; side: number; on: boolean }>();
  /** The names of the two lights, and where each stands from its light, px. Found once for each size of the page. */
  private readonly named = ['The buoy', "The app's boat"].map((text) => { const e = document.createElement('div'); e.className = 'label light'; e.style.opacity = '0'; $('labels').append(e); return { e, text, off: [0, 0] }; });
  private namedAt = '';

  constructor(private readonly story: Story, private readonly world: World, private readonly answer: Answer, private readonly meta: Meta) {
    $('photo').querySelector('img')!.src = `${import.meta.env.BASE_URL}buoy-noaa.webp`;
    this.notes();
    $('checked').querySelector('a')!.textContent = checked();
  }

  update(s: Status): void {
    const [text, small] = this.line(s);
    words.say(text, small, s.phase === 'dead');
    $('words').classList.toggle('room', s.phase === 'opening' || s.phase === 'end');
    this.buttons(s);
    $('corner').classList.toggle('off', s.phase === 'opening');
    $('checked').hidden = s.phase !== 'opening';
    $('checked').classList.toggle('off', s.t < SHOTS[2] + 1.8);
    // Nothing to skip once the answer is on the screen.
    $('skip').hidden = s.phase === 'end' || s.phase === 'dive' || s.phase === 'above' && s.beat!.marker > 0;
    $('sea').classList.toggle('draw', s.phase === 'plan');
    $('title').classList.toggle('off', s.phase !== 'opening');
    $('photo').classList.toggle('off', s.phase !== 'end' || s.t < 1.0 || s.t > 4.4);
    this.number(s);
    this.kind(s);
    this.place(s);
    this.name(s);
  }

  /** The film gives way to another part: its names go with it. */
  leave(): void {
    for (const { e } of [...this.labels.values(), ...this.named]) e.style.opacity = '0';
    this.namedAt = '';
  }

  private line(s: Status): [string, boolean] {
    switch (s.phase) {
      case 'opening': return [s.t < 0.15 ? '' : s.t < SHOTS[1] - 0.2 ? 'A boat is missing.' : s.t < SHOTS[2] - 0.2 ? 'Last seen here, 24 hours ago.' : ASK, false];
      case 'rise': return [s.t < 0.5 ? '' : 'You start where it was last seen.', false];
      case 'plan': return [s.plannedKm < 0.5 ? 'Drag across the water. The boat follows your line until the diesel runs out.' : 'Keep drawing until the tank is empty.', true];
      case 'run': return [s.own ? '' : s.t < 1.2 ? 'You start where it was last seen.' : 'Then wider, and wider.', false];
      case 'dead': return [s.t < 1.2 ? '' : 'Nothing. And the tank is empty.', false];
      case 'lost': return [s.t < 0.2 || s.t > 4.2 ? '' : 'Its engine stopped. The sea did not.', false];
      case 'above': return [s.beat!.caption, false];
      case 'dive': return ['', false];
      case 'end': return [s.t < 4.6 ? `This was a real NOAA buoy. The boat is a story. The drift is real.` : verdict(this.answer, this.meta, s.own ? s.mine : null), false];
    }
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
    words.number(big, under);
  }

  /** What in this shot is real, what is the model, what is story. */
  private kind(s: Status): void {
    const sky = `<b>Real data:</b> cloud positions, NASA, ${date(this.meta.sky, DAY)}`;
    const buoy = `<b>Real data:</b> NOAA buoy ${this.meta.id}, its place and drift`;
    const story = '<b>Drawn:</b> the boat, the sea';
    const b = s.beat;
    // The lights are runs of the model. Not all of them are in the picture, so the number is counted in it.
    const lights = s.lights === null ? '' : b!.marker > 0 ? `\n<b>Model:</b> ${s.lights.toLocaleString('en-US')} of ${RUNS} runs in view, one small light each` : `\nAbout ${(Math.round(s.lights / 1000) * 1000).toLocaleString('en-US')} in view, one small light each`;
    const high = s.alt > 9_000;
    // One tag at a time: the clouds while the sea is first seen from above, then whatever is new in the picture.
    const text = s.phase === 'above'
      ? s.t < 0.6 ? story : b!.marker > 0 ? buoy + lights : b!.app !== 'waiting' ? '<b>Calculated:</b> the search, no boat went out' : b!.glow > 0.3 ? `<b>Model:</b> drift, ${RUNS} runs on ocean current data${lights}` : sky
      : s.phase === 'dive' || s.phase === 'end' ? buoy : high ? sky : story;
    words.tag(text);
  }

  private buttons(s: Status): void {
    const want = s.phase === 'opening' && s.t > SHOTS[2] + 1.2 ? 'search' : s.phase === 'end' && s.t > 5.0 ? 'end' : '';
    words.acts(want, () => want === 'search' ? [['Search where it was last seen', () => this.story.search()]]
      : want === 'end' ? [['One buoy proves nothing. See all 173.', () => { location.hash = '#/proof'; }], ['Another real buoy. Can you beat the app?', () => { location.hash = '#/beat'; }], ['Draw your own search', () => this.story.again(), true], this.other(), ['What is real here', () => $<HTMLDialogElement>('notes').showModal(), true]] : []);
  }

  /** The next story, by its sea. */
  private other(): Act {
    const next = STAGES[(STAGES.findIndex((s) => s.key === this.meta.key) + 1) % STAGES.length];
    return [next.title, () => { location.hash = next.key && `#/${next.key}`; }, true];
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

  /** "It was here": what the two lights are. The names keep clear of both lights, of each other and of all other words. */
  private name(s: Status): void {
    const on = s.phase === 'above' && s.beat!.marker >= 1;
    if (!on && !(s.phase === 'dive' && s.t < 0.5)) { for (const { e } of this.named) e.style.opacity = '0'; this.namedAt = ''; return; }
    const { buoy, boat } = this.story.found;
    const at = [buoy, boat].map((p) => this.world.toScreen(...p));
    const key = `${innerWidth} ${innerHeight}`;
    if (on && key !== this.namedAt && at[0] && at[1]) {
      this.namedAt = key;
      const r = Math.max(12, 0.017 * innerHeight);
      const words: Box[] = [...at.map((p): Box => [p!.x - r, p!.y - r, p!.x + r, p!.y + r]), ...['say', 'tag', 'corner'].map((id) => boxOf($(id)))];
      this.named.forEach((n, i) => {
        const [p, other] = [at[i]!, at[1 - i]!];
        n.e.textContent = n.text; // not before: nothing of the answer stands in the page until it shows
        const size = [n.e.offsetWidth, n.e.offsetHeight] as const;
        const [x, y] = beside(p, size, [innerWidth, innerHeight], words, [], p.x < other.x ? Math.PI : 0);
        n.off = [x - p.x, y - p.y];
        words.push([x, y, x + size[0], y + size[1]]);
      });
    }
    this.named.forEach(({ e, off }, i) => {
      const p = at[i];
      e.style.opacity = on && p ? '1' : '0';
      if (p) e.style.transform = `translate(${(p.x + off[0]).toFixed(1)}px, ${(p.y + off[1]).toFixed(1)}px)`;
    });
  }

  private notes(): void {
    const d = $<HTMLDialogElement>('notes');
    d.innerHTML = notes(this.answer, this.meta);
    d.querySelector('button')!.addEventListener('click', () => d.close());
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  }
}
