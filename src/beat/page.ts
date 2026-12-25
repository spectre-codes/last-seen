// The words of the game. The score is kept in this page and nowhere else.
import type { BuoyCase } from '../model/drift.ts';
import { TANK_KM, type Pt } from '../model/track.ts';
import { words, type Act } from '../story/words.ts';
import { Draw, add, round, tell, type Score, type Try } from './play.ts';
import { AT, type BeatTale } from './tale.ts';

const FINE = matchMedia('(pointer: fine)').matches;
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const day = (iso: string, o: Intl.DateTimeFormatOptions = {}): string => new Date(iso).toLocaleString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric', ...o });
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
    this.labels = Array.from({ length: 5 }, () => { const e = document.createElement('div'); e.className = 'label'; e.style.opacity = '0'; $('labels').append(e); return e; });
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
    const hours = r.prepared.tEndH - r.prepared.tStartH;
    if (you) words.number(''); else words.number(s.calm ? hours.toFixed(0) : String(Math.floor(s.hour())), s.calm ? 'hours of drift' : 'hours after last seen');
    const real = `<b>Real data:</b> NOAA buoy ${c.platform_code}, ${day(c.t_end)}`;
    words.tag(!you ? '<b>Real data:</b> ocean currents at five points, blended between them' : since < AT.truth ? '<b>Calculated:</b> the searches, no boat went out' : `${real}\n<b>Model:</b> drift, shown as the glow\n<b>Calculated:</b> the searches, no boat went out`);
    words.say(!you ? `A real buoy was last seen here. Where is it ${hours.toFixed(0)} hours later?<small>${c.basin}, ${day(c.t_start, { hour: '2-digit', minute: '2-digit' })} UTC. The specks show how the water moved. ${FINE ? 'Click' : 'Tap'} once where you would search. The boat has ${TANK_KM} km of diesel and pays the way there.${FINE ? ' Or use the arrow keys and Enter.' : ''}</small>`
      : since < AT.ran ? 'Your search.' : since < AT.truth ? 'All three, with the same tank.' : !s.resting ? 'It was here.'
      : `<span class="verdict"></span>It drifted <b>${r.driftKm.toFixed(1)} km</b>.<span class="three">${([['You', you], ['Last seen', r.seen], ['The app', r.app]] as const).map(([n, t]) => `<span>${n}</span><span>${how(t)}</span>`).join('')}</span><small class="score">${tell(this.score)}</small>`);
    const keys = !!s.aim?.keys;
    const name = you ? (s.resting ? 'done' : '') : keys ? 'aim' : '';
    words.acts(name, (): readonly Act[] => name === 'done' ? [['Another real buoy', () => this.next()], ['See all 173', () => { location.hash = '#/proof'; }], ['Plan a search', () => { location.hash = '#/search'; }]] : name === 'aim' ? [['Search here', () => this.press()]] : []);
    this.place();
  }

  /** Names beside the marks. Each takes the first free corner, so that two never lie on each other. */
  private place(): void {
    const { round: r, you, since, aim, world: w } = this.tale;
    const all = !!you && since > AT.ran;
    const show: [string, Pt | null][] = [
      [`Buoy ${r!.case.platform_code}${w.aspect < 1 ? '' : `, ${day(r!.case.t_end, { month: 'short', year: undefined })}`}`, all && since > AT.truth ? r!.truth : null],
      ['You', you ? you.centre : null],
      ['Last seen', !you || all ? [0, 0] : null],
      ['The app', all ? r!.app.centre : null],
      ['Search here', aim ? aim.at : null],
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
}
