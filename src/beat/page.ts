// The words of the game. The score is kept in this page and nowhere else.
import type { BuoyCase } from '../model/drift.ts';
import { TANK_KM, type Pt } from '../model/track.ts';
import { words, type Act } from '../story/words.ts';
import { Draw, add, round, tell, type Score, type Try } from './play.ts';
import { AT, type BeatTale } from './tale.ts';

const FINE = matchMedia('(pointer: fine)').matches;
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const day = (iso: string, o: Intl.DateTimeFormatOptions = {}): string => new Date(iso).toLocaleString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric', ...o });
const verdict = (you: Try, app: Try): string => you.found && app.found ? 'You both found it.' : you.found ? 'You beat the app.' : app.found ? 'The app found it. You did not.' : 'Nobody found it this time.';
const by = (t: Try): string => t.found ? 'found it' : `missed it by ${t.closest.toFixed(1)} km`;
const passed = (you: Try, app: Try): string => `You ${by(you)}. The app ${by(app)}.`;
const how = (t: Try): string => t.found ? `found after ${(t.after ?? 0).toFixed(0)} km` : `not found, ${t.closest.toFixed(1)} km away at best`;

export class BeatPage {
  score: Score = { of: 0, you: 0, seen: 0, app: 0 };
  private state: 'load' | 'bad' | 'play' = 'load';
  private cases: BuoyCase[] | null = null;
  private draw: Draw | null = null;
  private counted = false;
  private run = 0;
  private readonly labels: HTMLElement[];

  constructor(private readonly tale: BeatTale) {
    this.labels = Array.from({ length: 6 }, () => { const e = document.createElement('div'); e.className = 'label'; e.style.opacity = '0'; $('labels').append(e); return e; });
  }

  enter(): void { document.body.dataset.room = 'beat'; void this.load(); }
  leave(): void { delete document.body.dataset.room; this.run++; this.tale.drop(); $('sea').classList.remove('draw'); for (const e of this.labels) e.style.opacity = '0'; }

  private async load(): Promise<void> {
    const mine = ++this.run;
    this.state = 'load';
    try {
      this.cases ??= await fetch(`${import.meta.env.BASE_URL}cases.json`).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json() as Promise<BuoyCase[]>; });
      if (mine !== this.run) return;
      this.draw ??= new Draw(this.cases!.length);
      this.state = 'play';
      this.next(new URLSearchParams(location.hash.split('?')[1] ?? '').get('buoy'));
    } catch (e) { if (mine === this.run) { console.warn(e); this.state = 'bad'; } }
  }

  /** The next buoy, drawn at random. An address can ask for one by its number. */
  next(id: string | null = null): void {
    const asked = id ? this.cases!.findIndex((c) => c.platform_code === id) : -1;
    this.counted = false;
    this.tale.set(round(this.cases![asked >= 0 ? asked : this.draw!.next()]));
  }

  private get waiting(): boolean { return this.state === 'play' && !!this.tale.round && !this.tale.you; }
  over(at: Pt | null): void { if (this.waiting) this.tale.aim = at && { at, keys: false }; }
  tap(at: Pt | null): void { if (this.waiting && at) this.tale.choose(at); }
  arrow(x: number, y: number): void {
    if (!this.waiting) return;
    const a = this.tale.aim?.at ?? [0, 0];
    this.tale.aim = { at: [a[0] + 2 * x, a[1] + 2 * y], keys: true };
  }
  press(): void { const { aim } = this.tale; if (this.waiting && aim?.keys) this.tale.choose(aim.at); }

  update(): void {
    const { tale: s } = this;
    const { round: r, you, since } = s;
    $('title').classList.add('off');
    $('photo').classList.add('off');
    $('words').classList.remove('room');
    $('sea').classList.toggle('draw', this.waiting);
    $('skip').hidden = !you || s.resting;
    if (you && s.resting && !this.counted) { this.counted = true; this.score = add(this.score, you, r!); }
    if (this.state !== 'play' || !r) {
      words.number('');
      words.tag('');
      words.say(this.state === 'bad' ? 'The buoys could not be loaded just now.' : 'Fetching the 173 buoys.');
      words.acts(this.state === 'bad' ? 'bad' : '', () => this.state === 'bad' ? [['Try again', () => void this.load()]] : []);
      return;
    }
    const { case: c } = r;
    const hours = (r.prepared.tEndH - r.prepared.tStartH).toFixed(0);
    const drifting = !!you && since < AT.drifted + 0.3;
    // One large number at a time: the hours while it drifts, then the diesel both boats have left.
    if (!you || since >= AT.truth) words.number('');
    else if (drifting) words.number(String(Math.floor(s.drift * Number(hours))), 'hours later');
    else words.number(`${(TANK_KM - s.burnt[1 - +(s.burnt[0] >= s.burnt[1])]).toFixed(0)} km`, 'of diesel left');
    const real = `<b>Real data:</b> NOAA buoy ${c.platform_code}, ${day(c.t_end)}`;
    const drawn = '<b>Drawn:</b> sea, light and boats. Distances are shrunk';
    words.tag(!you ? `<b>Real data:</b> ocean currents\n${s.names ? drawn : 'at five points, blended between them'}` : drifting ? `<b>Calculated:</b> its way, from real ocean currents\n${s.names ? `${drawn}` : ''}`
      : since < AT.truth ? `<b>Calculated:</b> the searches, no boat went out\n${s.names ? drawn : ''}` : s.names && since < AT.cut ? `${real}\n${drawn}` : `${real}\n<b>Calculated:</b> the searches, no boat went out${s.names ? '\n<b>Drawn:</b> the light and the sky' : ''}`);
    words.say(!you ? `A buoy was lost here. Where would you search a day later?<small>The ${s.names ? 'foam' : 'light'} shows which way the current runs. ${FINE ? 'Click' : 'Tap'} the sea.</small>`
      : drifting ? 'The current drags it away.<small>This is how the app works out its way.</small>'
      : since < AT.ran + 0.2 ? 'Now you and the app search.<small>Same start, same diesel.</small>' : since < AT.truth ? 'So, where was it?'
      : !s.resting ? `It was here.<small>${passed(you, r.app)}</small>`
      : `<span class="verdict"></span>${verdict(you, r.app)}<small>The sea carried it <b>${r.driftKm.toFixed(1)} km</b> in ${hours} hours.</small><span class="three">${([['You', you], ['The app', r.app], ['Last seen', r.seen]] as const).map(([n, t]) => `<span>${n}</span><span>${how(t)}</span>`).join('')}</span><small class="score">${tell(this.score)}</small>`);
    const keys = !!s.aim?.keys;
    const name = you ? (s.resting ? 'done' : '') : keys ? 'aim' : '';
    words.acts(name, (): readonly Act[] => name === 'done' ? [['Try another buoy', () => this.next()], ['See all 173', () => { location.hash = '#/proof'; }], ['Watch it again', () => s.again(), true], ['Plan a search', () => { location.hash = '#/search'; }, true]] : name === 'aim' ? [['Search here', () => this.press()]] : []);
    this.place();
  }

  /** Names beside the marks. Each takes the first free corner, so that two never lie on each other. */
  private place(): void {
    if (this.tale.names) { this.pin(); return; }
    const { round: r, you, since, aim, world: w } = this.tale;
    const show: [string, Pt | null][] = [
      ['The buoy', you && since > AT.truth ? r!.truth : null],
      ['You', you ? you.centre : null],
      ['Last seen', [0, 0]],
      ['The app', you ? r!.app.centre : null],
      [aim ? this.tale.cost(aim.at).replaceAll('\n', ', ').replace('too far, for', 'too far for') : '', aim ? aim.at : null],
    ];
    const taken: [number, number, number, number][] = [];
    show.forEach(([name, at], i) => {
      const e = this.labels[i];
      const q = at && w.toScreen(...at);
      e.style.opacity = q ? '1' : '0';
      if (!q) return;
      if (e.textContent !== name) e.textContent = name;
      const [W, H] = [e.offsetWidth, e.offsetHeight];
      const spots = [[14, 8], [14, -8 - H], [-14 - W, 8], [-14 - W, -8 - H], [14, 12 + H], [14, -12 - 2 * H], [-14 - W, 12 + H], [-14 - W, -12 - 2 * H]].map(([dx, dy]) => [q.x + dx, q.y + dy] as const);
      const free = ([x, y]: readonly [number, number]): boolean => x > 6 && x + W < innerWidth - 6 && taken.every(([a, b, c, d]) => x > c || x + W < a || y > d || y + H < b);
      const [x, y] = spots.find(free) ?? spots[0];
      taken.push([x, y, x + W, y + H]);
      e.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    });
  }

  /** On the live sea a name stands over its boat, with a thin line down to it. Where two would touch, the later one stands higher. */
  private pin(): void {
    const taken: [number, number, number, number][] = [];
    this.labels.forEach((e, i) => {
      const { name, at, below, tank } = this.tale.pins[i] ?? { name: '', at: null };
      e.className = `label pin${below ? ' below' : ''}${tank === undefined ? '' : ' tank'}`;
      if (tank !== undefined) e.style.setProperty('--go', `${(100 * tank).toFixed(1)}%`);
      e.style.opacity = at && name ? '1' : '0';
      if (!at || !name) return;
      if (e.textContent !== name) e.textContent = name;
      const [W, H] = [e.offsetWidth, e.offsetHeight];
      const x = Math.min(innerWidth - W - 8, Math.max(8, at.x - W / 2));
      let up = 22;
      const top = (): number => (below ? at.y + up : at.y - up - H);
      const clash = (): boolean => taken.some(([a, b, c, d]) => x < c + 8 && x + W + 8 > a && top() < d + 3 && top() + H + 3 > b);
      for (let k = 0; k < 6 && clash(); k++) up += H * 0.6;
      taken.push([x, top(), x + W, top() + H]);
      e.style.setProperty('--up', `${(up - 5).toFixed(0)}px`);
      e.style.setProperty('--at', `${(at.x - x).toFixed(1)}px`);
      e.style.transform = `translate(${x.toFixed(1)}px, ${top().toFixed(1)}px)`;
    });
  }
}
