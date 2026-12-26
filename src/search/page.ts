// The words of the search tool: the form with its map, the plan in plain sentences, and the card.
import compass from '../data/compass.json';
import coxs from '../data/coxs.json';
import example from '../data/example.json';
import galle from '../data/galle.json';
import { xyKmToLatlon } from '../model/geo.ts';
import type { Pt } from '../model/track.ts';
import { roomLinks } from '../story/rooms.ts';
import { words } from '../story/words.ts';
import { card, type CardFacts } from './card.ts';
import { Chart } from './chart.ts';
import { LEEWAY, leeway } from './leeway.ts';
import { declination, deg, magnetic } from './north.ts';
import { LIMIT, SEES, check, hoursNeeded, type Ask } from './plan.ts';
import { read, show } from './position.ts';
import { onLand } from './land.ts';
import { NoSea, fetchSea, prepareSea, type Sea, type SeaData } from './sea.ts';
import { beside, boxOf, trouble, type Box } from './room.ts';
import { DRIFT_S, ROUTE_S, type Search, type ToolTale } from './tale.ts';
import { clock, later, local, minutes, zone } from './words.ts';
import { darkFrom, sunset } from './sun.ts';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const HOUR = 3_600_000;
interface Sample { name: string; ask: Ask; sea: SeaData }
const sample = (name: string, d: { ask: unknown; sea: unknown }): Sample => ({ name, ask: d.ask as Ask, sea: d.sea as SeaData });
/** Searches to practise on. None of them happened; the ocean data is real and stored with the app, so they need no network. */
export const SAMPLES: Record<string, Sample> = { karachi: sample('Karachi', example), galle: sample('Galle', galle), coxs: sample("Cox's Bazar", coxs) };
const EXAMPLE = SAMPLES.karachi.ask;
const LAND = 'That is land. Tap the water.';
const CALL = '<b>Call the coast guard or rescue service first.</b> This is a student project and has never been tested on a real missing boat.';

/** A search in the address, so that it can be reloaded and shared. */
export const toHash = (a: Ask): string => `#/search?${new URLSearchParams({ at: `${a.lat.toFixed(4)},${a.lon.toFixed(4)}`, seen: new Date(a.seen).toISOString().slice(0, 16), from: a.harbour.map((v) => v.toFixed(4)).join(), leave: new Date(a.leave).toISOString().slice(0, 16), kmh: String(a.speedKmh), l: String(a.litres), lh: String(a.litresPerHour), keep: String(a.reservePct), what: a.what, see: String(a.sightKm) }).toString().replaceAll('%2C', ',').replaceAll('%3A', ':')}`;
export function fromHash(hash: string): Ask | null {
  const q = new URLSearchParams(hash.split('?')[1] ?? '');
  if (!q.has('at')) return null;
  const pair = (s: string | null): [number, number] => { const [a, b] = (s ?? '').split(',').map(Number); return [a, b]; };
  const [lat, lon] = pair(q.get('at'));
  const n = (k: string): number => Number(q.get(k) ?? NaN);
  return { lat, lon, seen: Date.parse(`${q.get('seen')}Z`), leave: Date.parse(`${q.get('leave')}Z`), harbour: pair(q.get('from')), speedKmh: n('kmh'), litres: n('l'), litresPerHour: n('lh'), reservePct: n('keep'), what: leeway(q.get('what') ?? '').key, sightKm: n('see') };
}

/** The label for what is left of the glow. */
const LEFT = 3;

export class SearchPage {
  private put: { key: string; at: Pt | null } = { key: '', at: null };
  /** Where each name stands from its point, px: now, and where it is going. */
  private readonly moved = [0, 1, 2].map(() => ({ off: [0, 0] as Pt, to: [0, 0] as Pt, on: false }));
  private last = 0;
  private asks: Ask[] = [EXAMPLE];
  private data: SeaData = SAMPLES.karachi.sea;
  /** The stored sample on the screen, if it is one; and whether this is practice, also after its point was moved. */
  private sample: string | null = 'karachi';
  private practice = true;
  private mode: 'form' | 'plan' | 'wait' = 'plan';
  private shown: Search | null = null;
  private picking: 'at' | 'from' = 'at';
  private chart: Chart | null = null;
  private readonly labels: HTMLElement[];
  private run = 0;

  constructor(private readonly tool: ToolTale) {
    this.labels = ['Last seen', 'Harbour', 'Start here', 'Where it could still be if this search finds nothing'].map((t) => { const e = document.createElement('div'); e.className = 'label'; e.textContent = t; e.style.opacity = '0'; $('labels').append(e); return e; });
    this.labels[LEFT].classList.add('long');
    $('call').innerHTML = CALL;
  }

  enter(): void {
    document.body.dataset.room = 'search';
    $('call').hidden = false;
    const a = fromHash(location.hash);
    const q = new URLSearchParams(location.hash.split('?')[1] ?? '');
    this.practice = !a || q.has('practice');
    if (a) void this.load([a]); else this.example(q.get('sample'));
  }
  leave(): void {
    delete document.body.dataset.room;
    $('call').hidden = true;
    this.run++;
    this.panel(false);
    this.chart?.show(false);
    for (const e of this.labels) e.style.opacity = '0';
  }

  private panel(on: boolean): void { const e = $('search'); e.classList.toggle('off', !on); e.inert = !on; }

  private example(key: string | null = null): void {
    const k = key && key in SAMPLES ? key : 'karachi';
    [this.sample, this.practice, this.data, this.asks] = [k, true, SAMPLES[k].sea, [SAMPLES[k].ask]];
    this.work();
  }
  /** Fetches the ocean data for these searches and works them out. */
  private async load(asks: Ask[]): Promise<void> {
    const mine = ++this.run;
    const last = asks[asks.length - 1];
    const wrong = check(last);
    if (wrong) { this.form(last, wrong); return; }
    this.sample = null;
    this.asks = asks;
    this.mode = 'wait';
    this.panel(false);
    this.chart?.show(false);
    words.say('Asking for the ocean data.', false, true);
    try {
      const d = await fetchSea(last.lat, last.lon, last.seen, last.seen + hoursNeeded(last) * HOUR);
      if (mine !== this.run) return;
      this.data = d;
      this.work();
    } catch (e) {
      if (mine !== this.run) return;
      if (!(e instanceof NoSea)) console.warn(e);
      this.form(last, e instanceof NoSea ? e.message : 'Something went wrong. Try again.');
    }
  }
  private work(): void {
    const sea: Sea = prepareSea(this.data, this.asks[0].seen);
    const why = this.tool.solve(this.asks, sea);
    if (why) { this.form(this.asks[this.asks.length - 1], why); return; }
    this.mode = 'plan';
    this.shown = null;
    this.panel(false);
    this.chart?.show(false);
  }

  /** A tap on the water moves the last seen point there and plans again, with the ocean data of the new place. */
  tap(at: Pt | null): void {
    if (this.mode !== 'plan' || !this.tool.resting || !at) return;
    const a = this.asks[0];
    const [lat, lon] = xyKmToLatlon(...at, a.lat, a.lon);
    if (onLand(this.tool.rings, lat, lon)) { $('land').textContent = LAND; return; }
    location.hash = `${toHash({ ...a, lat, lon })}${this.practice ? '&practice=1' : ''}`;
  }

  /** Called with every picture. */
  update(): void {
    const { tool } = this;
    $('title').classList.add('off');
    $('photo').classList.add('off');
    words.number('');
    words.acts('', () => []);
    $('skip').hidden = this.mode !== 'plan' || tool.resting;
    words.tag(this.mode === 'form' ? '' : `${this.practice ? '<b>Practice.</b> Not a rescue service.\n' : ''}${this.tool.t < ROUTE_S ? '<b>Model:</b> drift on ocean current and wind data' : '<b>Calculated:</b> the search, no boat went out'}`);
    if (this.mode === 'plan') {
      const again = tool.done.length > 1;
      words.say(tool.resting ? '' : tool.t < DRIFT_S - 0.5 ? (again ? 'They keep drifting.' : 'Since it was last seen, it drifts.') : tool.t < ROUTE_S ? 'This is where it may be when you get there.' : 'One boat, one tank, and home again.');
      if (tool.resting && this.shown !== tool.now) this.tell(tool.now!);
    } else if (this.mode === 'form') words.say('');
    this.place();
  }

  /** All words but the names: no name may lie on them. */
  private words(): Box[] {
    const on = ['call', 'tag', 'corner', 'say'].map($).filter((e) => !e.hidden && !e.classList.contains('off') && e.textContent).map(boxOf);
    // On a phone the panel fades in above its first words, and the sea shows through there.
    const panel = $('search');
    if (panel.classList.contains('off') || !panel.firstElementChild) return on;
    const [l, t, r, b] = boxOf(panel);
    return [...on, [l, Math.max(t, boxOf(panel.firstElementChild)[1]), r, b]];
  }

  /** The ways as lines on the page. The harbour is often out of sight, so the straight ones are followed in small steps, as far as they show. */
  private lines(): { x: number; y: number }[][] {
    const { tool } = this;
    const steps = (w: readonly Pt[]): Pt[] => w.flatMap((p, i) => (i ? Array.from({ length: 24 }, (_, k): Pt => [w[i - 1][0] + ((p[0] - w[i - 1][0]) * (k + 1)) / 24, w[i - 1][1] + ((p[1] - w[i - 1][1]) * (k + 1)) / 24]) : [p]));
    return [tool.ways.pattern, steps([tool.ways.out[0], tool.ways.pattern[0]]), steps(tool.ways.home)].map((w) => w.map((p) => tool.world.toScreen(...p)).filter((p) => p !== null));
  }

  /**
   * The names of the three places. Each keeps its side of its point until a word or a line is in its way, then it slides to a
   * free one. The lines count from the moment the picture has closed in, before they are drawn. What still lies under words is left out of them.
   */
  private place(): void {
    const { tool } = this;
    const s = this.mode === 'plan' ? tool.now : null;
    const at: (Pt | null)[] = s ? [[0, 0], tool.harbour(), tool.t > DRIFT_S ? s.plan.start : null] : [null, null, null];
    const spots = at.map((p) => p && tool.world.toScreen(...p));
    const words = this.words();
    const lines = s && tool.t > DRIFT_S ? this.lines() : [];
    const dots = spots.flatMap((q): Box[] => (q ? [[q.x - 6, q.y - 6, q.x + 6, q.y + 6]] : []));
    const k = 1 - Math.exp(-6 * Math.max(0, tool.t - this.last));
    this.last = tool.t;
    const taken: Box[] = [];
    this.labels.slice(0, LEFT).forEach((e, i) => {
      const [q, m] = [spots[i], this.moved[i]];
      e.style.opacity = q ? '1' : '0';
      if (!q) { m.on = false; return; }
      const size = [e.offsetWidth, e.offsetHeight] as const;
      const box = ([x, y]: Pt): Box => [q.x + x, q.y + y, q.x + x + size[0], q.y + y + size[1]];
      const others = [...words, ...dots, ...taken];
      const now = box(m.to);
      if (!m.on || now[0] < 4 || now[1] < 4 || now[2] > innerWidth - 4 || now[3] > innerHeight - 4 || trouble(now, others, lines)) {
        const [x, y] = beside(q, size, [innerWidth, innerHeight], others, lines, at[i]![0] < (i ? 0 : s!.plan.start[0]) ? Math.PI : 0, [4, 2]);
        m.to = [x - q.x, y - q.y];
      }
      m.off = m.on ? [m.off[0] + (m.to[0] - m.off[0]) * k, m.off[1] + (m.to[1] - m.off[1]) * k] : m.to;
      m.on = true;
      taken.push(box(m.to));
      e.style.transform = `translate(${(q.x + m.off[0]).toFixed(1)}px, ${(q.y + m.off[1]).toFixed(1)}px)`;
    });
    this.placeLeft(s, [...words, ...dots, ...taken], lines);
    tool.words = [...words, ...this.labels.filter((l) => l.style.opacity === '1').map(boxOf)];
  }

  /** At rest the glow is what is left after this search. Its label stands beside its brightest place, clear of the lines and of all other words. */
  private placeLeft(s: Search | null, words: readonly Box[], lines: readonly (readonly { x: number; y: number }[])[]): void {
    const { tool } = this;
    const e = this.labels[LEFT];
    const q = s && tool.resting ? tool.world.toScreen(...tool.left) : null;
    e.style.opacity = q ? '1' : '0';
    if (!q) { this.put.key = ''; return; }
    const key = [innerWidth, innerHeight, q.x.toFixed(0), q.y.toFixed(0), $('search').className, ...this.moved.map((m) => m.to.map(Math.round))].join();
    if (key !== this.put.key) this.put = { key, at: beside(q, [e.offsetWidth, e.offsetHeight], [innerWidth, innerHeight], words, lines) };
    e.style.transform = `translate(${this.put.at![0].toFixed(1)}px, ${this.put.at![1].toFixed(1)}px)`;
  }

  // ------------------------------------------------------------ the plan
  private facts(s: Search): CardFacts {
    const from = Date.parse(this.data.hours_utc[0] + ':00Z');
    const at = (h: number): number => (s.ask.seen + h * HOUR - from) / HOUR;
    const w = this.data.waves.height_m.slice(Math.floor(at(s.plan.leaveH)), Math.ceil(at(s.plan.homeH)) + 1).filter((v): v is number => v !== null);
    const [a, b] = [Math.min(...w), Math.max(...w)];
    return { decl: declination(...s.plan.startLatLon, s.ask.leave), waves: w.length ? (a.toFixed(1) === b.toFixed(1) ? `${b.toFixed(1)} m` : `${a.toFixed(1)} to ${b.toFixed(1)} m`) : '', example: this.practice, weak: this.data.nulls.length > 0, sunset: sunset(...s.plan.startLatLon, s.ask.seen + s.plan.arriveH * HOUR) };
  }

  private tell(s: Search): void {
    this.shown = s;
    const { ask: a, plan: p } = s;
    const f = this.facts(s);
    const ms = (h: number): number => a.seen + h * HOUR;
    const when = (h: number): string => clock(ms(h));
    const what = leeway(a.what);
    const dark = darkFrom(...p.startLatLon, ms(p.arriveH), ms(p.endH));
    const warn = [
      dark !== null && (dark <= ms(p.arriveH) ? 'It is dark when you get there. Leave at another hour, so that you search by day.' : `It is dark from ${later(dark, ms(p.leaveH))}, before this search ends. In the dark you will hardly see a boat without a light.`),
      s.land && 'The straight way crosses land. You would have to go round it, and that costs more fuel than this plan counts.',
      f.weak && 'Near the coast the current data is weak: some of the points round this place have none.',
      p.arriveH > LIMIT.testedH + 12 && `That is ${p.arriveH.toFixed(0)} hours of drift. We tested ${LIMIT.testedH}.`,
      this.tool.done.length > 1 && `A second search is not tested at all. We assume that a boat passing within ${a.sightKm} km would have seen it ${SEES * 10} times in 10, and look where most of the runs are left.`,
    ].filter(Boolean) as string[];
    const some = p.legs.slice(0, 6);
    const box = $('search');
    box.innerHTML = `
      <h2>Go to <span class="pos">${show(...p.startLatLon)}</span></h2>
      ${this.practice ? `<p class="practice">Practice day: ${new Date(a.leave).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}${this.sample ? ', stored data' : ''}. Practise off ${Object.entries(SAMPLES).map(([k, v]) => `<button type="button" data-sample="${k}" aria-pressed="${k === this.sample}">${v.name}</button>`).join(', ')}, or tap the water to move the last seen point.</p>` : ''}
      <p class="warn" id="land" role="alert"></p>
      <p>${p.outKm.toFixed(0)} km from the harbour, compass ${deg(magnetic(p.outDeg, f.decl))}. Leave ${when(p.leaveH)}, be there ${later(ms(p.arriveH), ms(p.leaveH))}.</p>
      <p>Then steer by compass and clock at ${a.speedKmh} km/h, not by GPS:</p>
      <table><thead><tr><th scope="col">Leg</th>${some.map((_, i) => `<th scope="col">${i + 1}</th>`).join('')}</tr></thead>
        <tbody><tr><th scope="row">Compass</th>${some.map((l) => `<td>${deg(magnetic(l.trueDeg, f.decl))}</td>`).join('')}</tr><tr><th scope="row">Minutes</th>${some.map((l) => `<td>${Math.round(l.minutes)}</td>`).join('')}</tr></tbody></table>
      <p>${p.legs.length > some.length ? `${p.legs.length - some.length === 1 ? 'One more leg is' : `${p.legs.length - some.length} more legs are`} on the card. ` : ''}Turn home after ${minutes((p.endH - p.arriveH) * 60)}, found or not. Back ${later(ms(p.homeH), ms(p.leaveH))}. ${Math.ceil(p.litres)} litres used, ${Math.floor(a.litres - p.litres)} left.</p>
      ${f.waves ? `<p>Waves ${f.waves}. This does not say that it is safe to go.</p>` : ''}
      ${warn.map((w) => `<p class="warn">${w}</p>`).join('')}
      <p class="fine">In ${Math.round(p.share * 100)} of 100 model runs this search passes within ${a.sightKm} km. The square leans because the water carries it. ${what.key === 'buoy' ? '' : 'Wind rates are published. This combination has not been tested on real boats. '}On ${compass.buoys} real buoys, without wind, the model expected ${Math.round(compass.expected)} finds and ${compass.still} came true.</p>
      <p class="go"><button type="button" class="main" data-go="card">Print the card</button><button type="button" data-go="form">${this.practice ? 'Plan your own search' : 'Change this search'}</button><button type="button" data-go="nothing">Searched it, found nothing</button><button type="button" data-go="notes">What is real here</button></p>
      <form id="next" hidden><label>Leave again <input type="datetime-local" name="leave" required value="${local(Math.ceil((a.seen + p.homeH * HOUR) / HOUR + 1) * HOUR)}"></label><button type="submit" class="main">Plan the next search</button></form>${roomLinks('search')}`;
    this.panel(true);
    box.scrollTop = 0;
    const on = (go: string, run: () => void): void => box.querySelector(`[data-go=${go}]`)!.addEventListener('click', run);
    on('card', () => this.card(s));
    on('form', () => { this.form(this.practice ? null : this.asks[0]); });
    for (const e of box.querySelectorAll<HTMLElement>('[data-sample]')) e.addEventListener('click', () => { const to = `#/search?sample=${e.dataset.sample}`; if (location.hash === to) this.example(e.dataset.sample); else location.hash = to; });
    on('notes', () => $<HTMLDialogElement>('notes').showModal());
    const next = box.querySelector<HTMLFormElement>('#next')!;
    on('nothing', () => { next.hidden = false; next.scrollIntoView({ block: 'nearest' }); next.querySelector('input')!.focus(); });
    next.addEventListener('submit', (e) => {
      e.preventDefault();
      const leave = new Date(next.querySelector('input')!.value).getTime();
      const ask = { ...a, leave };
      const bad = check(ask) ?? (leave < a.seen + p.homeH * HOUR ? 'You are not home by then.' : null);
      if (bad) { let q = next.querySelector('p'); if (!q) { q = document.createElement('p'); q.className = 'warn'; q.setAttribute('role', 'alert'); next.append(q); } q.textContent = bad; return; }
      const asks = [...this.asks, ask];
      // The stored example data covers a few days; use it as long as it is long enough.
      const have = (Date.parse(this.data.hours_utc.at(-1)! + ':00Z') - a.seen) / HOUR;
      if (this.sample && have >= hoursNeeded(ask)) { this.asks = asks; this.work(); }
      else void this.load(asks);
    });
  }

  private card(s: Search): void {
    const d = $<HTMLDialogElement>('card');
    d.innerHTML = `<div class="tools"><button type="button" class="main">Print</button><button type="button">Close</button></div><article>${card(s, this.facts(s), this.tool.harbour())}</article>`;
    const [print, close] = d.querySelectorAll('button');
    print.addEventListener('click', () => window.print());
    close.addEventListener('click', () => d.close());
    d.showModal();
    d.scrollTop = 0;
  }

  // ------------------------------------------------------------ the form
  private form(a: Ask | null, trouble = ''): void {
    this.mode = 'form';
    this.shown = null;
    words.say('');
    const now = Math.floor(Date.now() / HOUR) * HOUR;
    const v = a ?? { ...EXAMPLE, lat: NaN, lon: NaN, seen: now - 12 * HOUR, leave: now + HOUR, harbour: [NaN, NaN] as const };
    const pos = (la: number, lo: number): string => (Number.isFinite(la) && Number.isFinite(lo) ? show(la, lo) : '');
    const time = (ms: number): string => (Number.isFinite(ms) ? local(ms) : '');
    const num = (name: string, label: string, val: number, unit: string, step = 'any'): string => `<label>${label}<span><input name="${name}" type="number" inputmode="decimal" min="0" step="${step}" required value="${Number.isFinite(val) ? val : ''}"> ${unit}</span></label>`;
    const box = $('search');
    box.innerHTML = `
      <h2>Where was it last seen?</h2>
      <form id="ask" novalidate>
        <label>Last seen<span><input name="at" autocomplete="off" placeholder="23° 54.0′ N, 66° 12.0′ E" value="${pos(v.lat, v.lon)}"><button type="button" data-pick="at" aria-pressed="true">on the map</button></span></label>
        <label>At this time<span><input name="seen" type="datetime-local" value="${time(v.seen)}"></span></label>
        <label>Your harbour<span><input name="from" autocomplete="off" placeholder="24° 50.4′ N, 66° 58.2′ E" value="${pos(...(v.harbour as [number, number]))}"><button type="button" data-pick="from" aria-pressed="false">on the map</button></span></label>
        <label>You leave<span><input name="leave" type="datetime-local" value="${time(v.leave)}"></span></label>
        <label>What is missing<span><select name="what">${LEEWAY.map((l) => `<option value="${l.key}"${l.key === v.what ? ' selected' : ''}>${l.name}</option>`).join('')}</select></span></label>
        ${num('speedKmh', 'Speed of your boat', v.speedKmh, 'km/h')}
        ${num('litres', 'Fuel on board', v.litres, 'litres')}
        ${num('litresPerHour', 'It burns', v.litresPerHour, 'litres an hour')}
        ${num('reservePct', 'Always keep back', v.reservePct, '%')}
        ${num('sightKm', 'You can see it from', v.sightKm, 'km')}
        <p class="fine">Times are ${zone(now)}, as on this device. We tested ${LIMIT.testedH} hours of drift and a view of ${EXAMPLE.sightKm} km to each side. A person in the water is seen from much less.</p>
        <p class="warn" role="alert">${trouble}</p>
        <p class="go"><button type="submit" class="main">Make the plan</button><button type="button" data-go="example">Show the example</button></p>
      </form>`;
    this.panel(true);
    box.scrollTop = 0;
    const f = box.querySelector('form')!;
    const get = (n: string): string => (f.elements.namedItem(n) as HTMLInputElement).value;
    // The boxes show a tenth of a minute (185 m). As long as nobody changes the text, the exact place behind it counts.
    const exact = { at: [v.lat, v.lon] as [number, number], from: [...v.harbour] as [number, number] };
    const place = (k: 'at' | 'from'): [number, number] | null => (get(k) && get(k) === pos(...exact[k]) ? exact[k] : read(get(k)));
    this.chart ??= new Chart($<HTMLCanvasElement>('chart'), this.tool.rings);
    const { chart } = this;
    const pick = (k: 'at' | 'from'): void => {
      this.picking = k;
      f.querySelectorAll<HTMLElement>('[data-pick]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.pick === k)));
      chart.show(true);
      $('chart').setAttribute('aria-label', k === 'at' ? 'Map. Click where it was last seen.' : 'Map. Click your harbour.');
    };
    const marks = (): void => {
      chart.marks = [];
      for (const [k, name] of [['at', 'Last seen'], ['from', 'Harbour']] as const) { const p = place(k); if (p) chart.marks.push({ lat: p[0], lon: p[1], name }); }
      chart.draw();
    };
    f.addEventListener('input', marks);
    for (const k of ['at', 'from'] as const) {
      f.querySelector(`[data-pick=${k}]`)!.addEventListener('click', () => pick(k));
      (f.elements.namedItem(k) as HTMLInputElement).addEventListener('focus', () => pick(k));
    }
    chart.onPick = (lat, lon) => {
      const dry = this.picking === 'at' && onLand(this.tool.rings, lat, lon);
      f.querySelector('.warn')!.textContent = dry ? LAND : '';
      if (dry) return;
      exact[this.picking] = [lat, lon];
      (f.elements.namedItem(this.picking) as HTMLInputElement).value = show(lat, lon);
      marks();
      if (this.picking === 'at' && !place('from')) pick('from');
    };
    f.querySelector('[data-go=example]')!.addEventListener('click', () => { if (location.hash === '#/search') this.example(); else location.hash = '#/search'; });
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const [at, from] = [place('at'), place('from')];
      const n = (k: string): number => (get(k) === '' ? NaN : Number(get(k)));
      const ask: Ask = { lat: at?.[0] ?? NaN, lon: at?.[1] ?? NaN, seen: new Date(get('seen')).getTime(), leave: new Date(get('leave')).getTime(), harbour: from ?? [NaN, NaN], speedKmh: n('speedKmh'), litres: n('litres'), litresPerHour: n('litresPerHour'), reservePct: n('reservePct'), what: get('what'), sightKm: n('sightKm') };
      const wrong = check(ask);
      if (wrong) { f.querySelector('.warn')!.textContent = wrong; return; }
      const to = toHash(ask);
      if (location.hash === to) void this.load([ask]); else location.hash = to;
    });
    chart.show(true);
    if (a && Number.isFinite(a.lat + a.lon + a.harbour[0] + a.harbour[1])) chart.frame([a.lat, a.lon], a.harbour);
    pick('at');
    marks();
  }
}
