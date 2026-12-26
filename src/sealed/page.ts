// The words of the sealed rounds. Every number comes out of the files. If the live ones cannot be loaded, the page shows the
// stored copy and says so; if nothing can be read, it says that and shows none.
import { words } from '../story/words.ts';
import { roomLinks } from '../story/rooms.ts';
import { clock, later, zone } from '../search/words.ts';
import { LOCAL, NoRounds, REPO, STORED, load, type Sealed, type Sheet } from './data.ts';
import type { RoundsTale } from './tale.ts';
import type { Pt } from '../model/track.ts';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const KEY = 'last-seen-guess';
const WAYS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
export const says = ([x, y]: Pt): string => `${Math.hypot(x, y).toFixed(1)} km ${WAYS[(Math.round(Math.atan2(x, y) / (Math.PI / 4)) + 8) % 8]}`;
const day = (iso: string): string => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
interface Guess { round: string; id: string; at: Pt }

/** The buoy to guess: of those whose answer is still to come, the one whose answer comes last. By rule, not by choice. */
export const openBuoy = (cases: readonly Sealed[], now: number): number | null => {
  let k: number | null = null;
  cases.forEach((c, i) => { const t = Date.parse(c.case.t_target); if (t > now && (k === null || t > Date.parse(cases[k].case.t_target))) k = i; });
  return k;
};

export class SealedPage {
  private state: 'load' | 'bad' | 'show' = 'load';
  private run = 0;
  private built = false;
  private told: number | null | undefined;
  private mine: Guess | null = null;
  private readonly labels: HTMLElement[];

  constructor(private readonly scene: RoundsTale) {
    this.labels = [0, 1, 2].map(() => { const e = document.createElement('div'); e.className = 'label'; e.style.opacity = '0'; $('labels').append(e); return e; });
  }

  enter(): void {
    const q = new URLSearchParams(location.hash.split('?')[1] ?? '');
    const [x, y] = [Number(q.get('x') ?? NaN), Number(q.get('y') ?? NaN)];
    try { this.mine = q.has('buoy') && Number.isFinite(x + y) ? { round: q.get('round') ?? '', id: q.get('buoy')!, at: [x, y] } : JSON.parse(localStorage.getItem(KEY) ?? 'null') as Guess | null; } catch { this.mine = null; }
    void this.fetch(this.mine?.round);
  }
  leave(): void {
    this.run++;
    this.panel(false);
    this.scene.drop();
    for (const e of this.labels) e.style.opacity = '0';
  }
  private panel(on: boolean): void { const e = $('sealed'); e.classList.toggle('off', !on); e.inert = !on; }

  private async fetch(round?: string): Promise<void> {
    const mine = ++this.run;
    this.state = 'load';
    this.built = false;
    this.panel(false);
    try {
      const sheet = await load(round);
      if (mine !== this.run) return;
      this.scene.set(sheet);
      this.state = 'show';
    } catch (e) {
      if (mine !== this.run) return;
      if (!(e instanceof NoRounds)) console.warn(e);
      this.scene.drop();
      this.state = 'bad';
      this.bad(e instanceof NoRounds ? e.message : '');
    }
  }

  private bad(why: string): void {
    const what = why === 'none' ? 'No round has been sealed yet.' : why.startsWith('form') ? 'The files are there, but not in the form this page knows, so it does not show them.' : 'The sealed predictions could not be loaded just now.';
    $('sealed').innerHTML = `
      <h2>No live data</h2>
      <p>${what}</p>
      <p>The predictions made in advance are kept in a public place of their own, <a href="${REPO}" rel="noopener">last-seen-sealed</a>, so that nobody can change them here. Without them this page shows nothing: no old numbers and no examples.</p>
      <p class="go"><button type="button" class="main">Try again</button></p>${roomLinks('sealed')}`;
    $('sealed').querySelector('button')!.addEventListener('click', () => void this.fetch());
    this.panel(true);
  }

  update(): void {
    const { scene: s } = this;
    $('title').classList.add('off');
    $('photo').classList.add('off');
    words.number('');
    $('skip').hidden = this.state !== 'show' || s.resting;
    const aiming = s.guess !== null && s.guess.at === null;
    const n = s.sheet?.cases.length ?? 0;
    words.tag(this.state !== 'show' ? '' : `<b>Model:</b> ${n} predictions, sealed in advance${s.answered.length && s.t > 4.8 ? `\n<b>Real data:</b> ${s.answered.length} ${s.answered.length === 1 ? 'answer' : 'answers'} from NOAA buoys` : ''}${LOCAL ? '\n<b>Local copy, for development</b>' : s.sheet?.stored ? `\nStored copy of ${day(s.sheet.updated)}` : ''}`);
    words.say(this.state === 'load' ? 'Opening the sealed predictions.' : this.state === 'bad' ? '' : aiming ? `Buoy ${s.sheet!.cases[s.guess!.of].id}. Tap where it will be.` : s.resting ? '' : s.t < 1 ? 'Locked before anyone knew.' : s.t < 4.8 ? 'This is where the app says they will be.' : 'And this is where they were.');
    words.acts(aiming ? 'aim' : '', () => (aiming ? [['Back', () => { s.guess = null; }]] : []));
    const rest = this.state === 'show' && s.t > s.rest + 0.5 && !aiming;
    if (rest && !this.built) { this.built = true; this.build(s.sheet!); }
    if (this.state === 'show') this.panel(rest);
    if (rest && s.picked !== this.told) this.tell();
    this.place(rest || aiming);
  }

  private build(d: Sheet): void {
    const { round: r } = d;
    const s = this.scene;
    const due = (iso: string | null): number => (iso ? Date.parse(iso) : NaN);
    const got = s.answered;
    const [a, b] = [got.filter((c) => c.score!.foundSeen).length, got.filter((c) => c.score!.foundApp).length];
    const mid = (v: number[]): string => { const q = [...v].sort((x, y) => x - y); return ((q[(q.length - 1) >> 1] + q[q.length >> 1]) / 2).toFixed(1); };
    const now = Date.now();
    const wait = now < due(r.t_target_min) ? 'The day is not over yet.' : now < due(r.t_target_max) ? 'The first answers are due, but none has been scored yet.' : 'The day is over, but the positions have not been read and scored yet.';
    const outside = d.cases.filter((_, i) => { const p = s.world.toScreen(...s.placeOf(i)); return !p; }).length;
    const time = (r.proofs ?? []).map((p) => `${p.type === 'rfc3161' ? `a time stamp from ${p.authority}` : 'a mark in the Bitcoin chain through OpenTimestamps'}, ${p.type === 'rfc3161' ? clock(Date.parse(p.time)) : p.status === 'confirmed' ? 'confirmed' : 'not confirmed yet'}`);
    const open = openBuoy(d.cases, now);
    const others = d.rounds.filter((o) => o.round_id !== r.round_id).sort((x, y) => due(y.sealed_at) - due(x.sealed_at)).slice(0, 5);
    $('sealed').innerHTML = `
      <h2>${r.n_cases} predictions, locked before the answers existed</h2>
      ${d.stored ? `<p><b>Stored copy of ${day(d.updated)}.</b> The live files did not load. <button type="button" class="link" data-go="live">Try again</button></p>` : ''}
      <p>On ${clock(Date.parse(r.sealed_at))} the app wrote down where ${r.n_cases} drifting buoys would be 24 hours after their last position. The first answer ${now < due(r.t_target_min) ? 'is' : 'was'} due ${later(due(r.t_target_min), Date.parse(r.sealed_at))}, the last ${later(due(r.t_target_max), due(r.t_target_min))}.</p>
      ${got.length ? `<table><thead><tr><td>${r.n_pending ? `${got.length} answers so far` : `${got.length} of ${r.n_cases} answers are in`}</td><th scope="col">Where<br>last seen</th><th scope="col">Ask<br>the app</th></tr></thead><tbody>
        <tr><th scope="row">Found</th><td${a > b ? ' class="more"' : ''}>${a}</td><td${b > a ? ' class="more"' : ''}>${b}</td></tr>
        <tr><th scope="row">Half of them were closer than</th><td>${mid(got.map((c) => c.score!.missSeen))} km</td><td>${mid(got.map((c) => c.score!.missApp))} km</td></tr></tbody></table>
        ${r.n_pending || r.n_no_fix ? `<p>${[r.n_pending ? `${r.n_pending} still open.` : '', r.n_no_fix ? `${r.n_no_fix} sent no position in time and will never have an answer.` : ''].join(' ').trim()}</p>` : ''}`
        : `<p class="big">0 of ${r.n_cases} answers are in.</p><p>${wait} There is no result to show, so we show none.</p>`}
      ${others.length ? `<p>${d.rounds.length} rounds so far${d.totals.n_scored ? `. All answers together, each buoy once a day: ${d.totals.n_scored} scored, ${d.totals.found_a} found where last seen, ${d.totals.found_b} by the app` : ', no answer scored yet'}. See the one of ${others.map((o) => `<button type="button" class="link" data-round="${o.round_id}">${clock(Date.parse(o.sealed_at))}</button>`).join(', ')}.</p>` : ''}
      <p id="sealed-one" aria-live="polite"></p>
      <p class="fine">Was it changed later? ${d.same ? `No: your browser has just worked out the fingerprint of the file, and it is the one on record (SHA-256 <span class="code">${d.fingerprint.slice(0, 8)}…${d.fingerprint.slice(-8)}</span>).` : `<b>the fingerprint of the file is not the one on record. Do not trust this round.</b>`} ${time.length ? `On record with it: ${time.join('; ')}.` : ''}${LOCAL ? '' : ` <a href="${d.stored ? STORED : `${REPO}/blob/main/`}${r.seal_path}" rel="noopener">The file</a>.`}</p>
      <p class="fine">These buoys are never counted with the 173, whose days were already past.${outside ? ` ${outside} ${outside === 1 ? 'lies' : 'lie'} outside this picture.` : ''} Times are ${zone(Date.now())}. ${d.stored ? 'Last' : `Read ${clock(Date.now())}, last`} update ${clock(Date.parse(d.updated))}.</p>
      <p class="go"><button type="button" class="main" data-go="guess"${open === null ? ' disabled' : ''}>${open === null ? 'No buoy is open for a guess now' : 'Lock your own guess'}</button><button type="button" data-go="notes">What is real here</button></p>${roomLinks('sealed')}`;
    $('sealed').querySelector('[data-go=notes]')!.addEventListener('click', () => $<HTMLDialogElement>('notes').showModal());
    $('sealed').querySelector('[data-go=live]')?.addEventListener('click', () => void this.fetch(r.round_id));
    $('sealed').querySelector('[data-go=guess]')!.addEventListener('click', () => { if (open !== null) { s.picked = null; s.guess = { of: open, at: null }; } });
    for (const e of $('sealed').querySelectorAll<HTMLElement>('[data-round]')) e.addEventListener('click', () => void this.fetch(e.dataset.round));
    this.told = undefined;
    const i = this.mine && this.mine.round === r.round_id ? d.cases.findIndex((c) => c.id === this.mine!.id) : -1;
    if (i >= 0) s.guess = { of: i, at: this.mine!.at };
  }

  /** A tap on the sea: the guess if one is being placed, else one buoy in words. */
  tap(x: number, y: number, sea: Pt | null): void {
    const { scene: s } = this;
    if (this.state !== 'show' || !s.resting) return;
    if (s.guess && !s.guess.at) {
      if (!sea) return;
      s.guess.at = sea;
      this.mine = { round: s.sheet!.round.round_id, id: s.sheet!.cases[s.guess.of].id, at: [+sea[0].toFixed(2), +sea[1].toFixed(2)] };
      try { localStorage.setItem(KEY, JSON.stringify(this.mine)); } catch { /* a private window keeps nothing */ }
      this.told = undefined;
      return;
    }
    s.guess = null;
    s.picked = s.at(x, y);
    this.told = undefined;
  }
  move(by: number): void {
    const { scene: s } = this;
    const n = s.sheet?.cases.length ?? 0;
    if (!s.resting || !n) return;
    if (s.guess && !s.guess.at) return;
    s.guess = null;
    s.picked = ((s.picked ?? (by > 0 ? -1 : 0)) + by + n) % n;
  }

  private tell(): void {
    const { scene: s } = this;
    this.told = s.picked;
    const e = $('sealed-one');
    const g = s.guess?.at ? s.guess : null;
    const c = g ? s.sheet!.cases[g.of] : s.picked === null ? null : s.sheet!.cases[s.picked];
    if (!c) { e.textContent = 'Each light is one buoy, all drawn from one starting point. Tap one, or use the arrow keys.'; return; }
    const due = Date.parse(c.case.t_target);
    const answer = c.score ? `It was ${says(c.score.truth)} of the start. The app was ${c.score.missApp.toFixed(1)} km off and ${c.score.foundApp ? 'found it' : 'did not find it'}.`
      : c.status === 'no_fix' ? 'It sent no position in time, so there is no answer.' : due > Date.now() ? `The answer comes after ${clock(due)}.` : 'The answer has not been scored yet.';
    if (g) {
      const off = c.score ? Math.hypot(c.score.truth[0] - g.at![0], c.score.truth[1] - g.at![1]) : null;
      const link = `${location.origin}${location.pathname}#/sealed?${new URLSearchParams({ round: s.sheet!.round.round_id, buoy: c.id, x: g.at![0].toFixed(2), y: g.at![1].toFixed(2) })}`;
      e.innerHTML = `<b>Your guess for buoy ${c.id}</b>, ${c.case.basin}: ${says(g.at!)} of the start. The app says ${says(c.pred)}. ${answer}${off === null ? ` It is kept on this device. <a href="${link}">Your guess as a link</a>` : ` You were ${off.toFixed(1)} km off.`}`;
    } else e.innerHTML = `<b>Buoy ${c.id}</b>, ${c.case.basin}, last position ${clock(Date.parse(c.case.t0))}. The app says ${says(c.pred)} of there. ${answer}`;
  }

  private place(on: boolean): void {
    const { scene: s } = this;
    const g = s.guess;
    const show: [string, Pt | null][] = [
      ['Last position', on && s.sheet ? [0, 0] : null],
      ['You', on && g?.at ? g.at : null],
      [g?.at ? (s.sheet!.cases[g.of].score ? 'It was here' : 'The app') : s.picked !== null && s.sheet ? s.sheet.cases[s.picked].id : '', on && s.sheet && (g?.at || s.picked !== null) ? s.placeOf(g?.at ? g.of : s.picked!) : null],
    ];
    // The start and the buoy keep their names on the far sides of each other, so that the names never touch.
    const [from, to] = [show[0][1], show[2][1]].map((p) => p && s.world.toScreen(...p));
    const south = !!from && !!to && to.y > from.y;
    show.forEach(([name, at], i) => {
      const e = this.labels[i];
      const q = at ? s.world.toScreen(...at) : null;
      e.style.opacity = q ? '1' : '0';
      if (!q) return;
      if (e.textContent !== name) e.textContent = name;
      const under = i === 0 ? !south : i === 2 && south;
      // Your own is on the left.
      const x = i === 1 ? q.x - 13 - e.offsetWidth : Math.min(q.x + 13, innerWidth - 8 - e.offsetWidth);
      e.style.transform = `translate(${Math.max(8, x).toFixed(1)}px, ${(under ? q.y + 5 : q.y - 5 - e.offsetHeight).toFixed(1)}px)`;
    });
  }
}
