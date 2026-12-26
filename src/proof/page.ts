// The words of the proof scene. Every number is counted from the lights in field.ts.
import { stageOf } from '../story/stages.ts';
import { roomLinks } from '../story/rooms.ts';
import { words } from '../story/words.ts';
import { BIG_DRIFTS, bigSection } from './big.ts';
import { LIGHTS, TANK_KM, farthest, found, table, type Light, type Row, type Search } from './field.ts';
import { fresh } from './fresh.ts';
import type { Rerun } from './rerun.ts';
import { AT, type ProofTale } from './tale.ts';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const all = LIGHTS.length;
const day = (iso: string): string => new Date(iso).toLocaleString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });

export class ProofPage {
  private readonly far = [Math.ceil(farthest(found(0))), Math.floor(farthest(found(1)))] as const;
  private readonly lost = all - found(1).length;
  private built = false;
  private told: number | null | undefined;
  private readonly name: HTMLElement;
  /** Whether the part about 2022 is what is being read: its heading has passed the middle of the panel. */
  private reading2022 = false;

  constructor(private readonly proof: ProofTale) {
    this.name = document.createElement('div');
    this.name.className = 'label';
    this.name.style.opacity = '0';
    $('labels').append(this.name);
  }

  leave(): void {
    $('proof').classList.add('off');
    $('proof').inert = true;
    this.name.style.opacity = '0';
  }

  update(): void {
    const { proof: p } = this;
    const { t } = p;
    $('title').classList.add('off');
    $('photo').classList.add('off');
    $('words').classList.remove('room');
    $('skip').hidden = p.resting;
    words.say(this.line(t));
    words.number(...this.number(t));
    const [real, both] = [`<b>Real data:</b> ${all} NOAA buoys, where each one drifted`, '<b>Calculated:</b> both searches, no boat went out'];
    words.tag(t < AT.first ? real : t < AT.left ? both : t < AT.rest ? real : this.reading2022 ? `<b>Real data:</b> ${BIG_DRIFTS} drifts of NOAA buoys in 2022\n${both}` : `${real}\n${both}`);
    words.acts('', () => []);
    const rest = t > AT.rest + 0.8;
    if (rest && !this.built) this.build();
    $('proof').classList.toggle('off', !rest);
    $('proof').inert = !rest;
    if (rest && p.picked !== this.told) this.tell();
    this.place(rest);
  }

  private line(t: number): string {
    if (t < 0.3) return '';
    if (t < AT.ask) return `${all} real buoys. All drawn from the same starting point.`;
    if (t < AT.firstDone + 0.4) return 'Look where they were last seen.';
    if (t < AT.pull + 1.4) return '';
    if (t < AT.pulled - 0.6) return `${all - found(0).length} were not there.`;
    if (t < AT.app) return '';
    if (t < AT.secondDone) return 'Ask the app.';
    if (t < AT.near) return ''; // two seconds of silence
    if (t < AT.left - 0.2) return 'Within 10 km, the simple search wins.';
    if (t < AT.left + 0.5) return '';
    return t < AT.rest - 0.3 ? 'We count them too.' : '';
  }

  private number(t: number): [string, string] {
    const { proof: p, far } = this;
    const done = found(0).length;
    if (t < AT.first) return ['', ''];
    if (t < AT.pulled - 0.3) return [String(p.count(0)), p.count(0) < done ? 'found' : `found, none farther than ${far[0]} km`];
    if (t < AT.second) return ['', ''];
    if (t < AT.near - 0.2) return [String(p.count(1)), p.count(1) < found(1).length ? 'found' : `found, the farthest at ${far[1]} km`];
    if (t < AT.near + 0.7) return ['', ''];
    if (t < AT.swap) return [String(p.close[0]), 'found where they were last seen'];
    if (t < AT.left - 0.2) return [String(p.close[1]), 'found by the app'];
    if (t < AT.left + 0.5 || t > AT.rest - 0.3) return ['', ''];
    return [String(this.lost), 'never found by the app'];
  }

  /** The table at rest. A heading picks the search whose finds are lit, a row picks the group that stands out. */
  private build(): void {
    this.built = true;
    const { proof: p } = this;
    const outside = p.outside();
    const box = $('proof');
    const rows = (by: 'km' | 'expected', of: Row[]): string => of.map((r) => `
      <tr data-by="${by}" data-from="${r.from}" data-to="${r.to}"><th scope="row"><button type="button" aria-pressed="false">${r.name}</button></th><td>${r.all}</td>${r.found.map((n, s) => `<td${n > r.found[1 - s] ? ' class="more"' : ''}>${n}</td>`).join('')}</tr>`).join('');
    const [km, expected] = [table('km'), table('expected')];
    box.innerHTML = `
      <h2>${all} real buoys. The same ${TANK_KM} km of diesel, spent two ways.</h2>
      <table>
        <thead><tr><td>Found by searching</td><th scope="col">Buoys<br>tested</th><th scope="col"><button type="button" data-search="0" aria-pressed="false">Where<br>last seen</button></th><th scope="col"><button type="button" data-search="1" aria-pressed="true">Ask<br>the app</button></th></tr></thead>
        <tbody>${rows('km', km.slice(3))}</tbody>
        <tbody><tr class="by"><th colspan="4" scope="rowgroup">How far they really drifted in about 24 hours</th></tr>${rows('km', km.slice(0, 3))}</tbody>
        <tbody><tr class="by"><th colspan="4" scope="rowgroup">How far the model expected, which is all you know before you search</th></tr>${rows('expected', expected.slice(0, 3))}</tbody>
      </table>
      <p id="one" aria-live="polite"></p>
      <p id="rerun" class="fine">Running all ${all} again on this device.</p>
      <p class="fine">The model was tuned on 55 other buoys, never on these. ${outside.length ? `${outside.length} lie outside this picture, up to ${farthest(outside).toFixed(1)} km out; ${outside.every((l) => l.reach[0] === null && l.reach[1] === null) ? 'neither search found them' : 'not all of them were found'}.` : ''}</p>
      <p id="fresh">${fresh()}</p>
      <p class="go"><button type="button" data-go="again" class="main">Watch again</button><button type="button" data-go="notes">What is real here</button></p>
      ${bigSection()}${roomLinks('proof')}`;
    box.scrollTop = 0;
    box.onscroll = () => { this.reading2022 = $('big').offsetTop - box.scrollTop < box.clientHeight / 2; };
    this.rerun();
    const pressed = (): void => {
      box.querySelectorAll<HTMLElement>('[data-search]').forEach((e) => e.setAttribute('aria-pressed', String(+e.dataset.search! === p.search)));
    };
    box.addEventListener('click', (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('button');
      if (!el) return;
      const { search, go } = el.dataset;
      const tr = el.closest('tr');
      if (search) { p.search = +search as Search; pressed(); }
      else if (go === 'again') { this.leave(); p.start(); pressed(); }
      else if (go === 'notes') $<HTMLDialogElement>('notes').showModal();
      else if (tr?.dataset.by) {
        const by = tr.dataset.by as 'km' | 'expected';
        const on = el.getAttribute('aria-pressed') !== 'true';
        const [from, to] = [+tr.dataset.from!, +tr.dataset.to!];
        box.querySelectorAll('tbody button').forEach((b) => b.setAttribute('aria-pressed', 'false'));
        el.setAttribute('aria-pressed', String(on));
        p.only = on ? (l: Light) => l[by] >= from && l[by] < to : null;
      }
    });
  }

  /** Counts again from the ocean currents, in a worker, and says what came out and how long it took. */
  private rerun(): void {
    const say = (r: Rerun | null): void => { $('rerun').textContent = r ? `All ${r.n} run again just now on this device, in ${r.ms < 10 ? r.ms.toFixed(1) : r.ms.toFixed(0)} ms: ${r.seen} found where last seen, ${r.app} by the app.` : 'Running them again did not work on this device.'; };
    try {
      const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<Rerun | null>) => { say(e.data); w.terminate(); };
      w.onerror = () => say(null);
    } catch { say(null); }
  }

  /** One buoy, in words. */
  private tell(): void {
    const { proof: p } = this;
    this.told = p.picked;
    const one = $('one');
    if (p.picked === null) { one.textContent = 'Each light is one buoy. Tap one, or use the arrow keys.'; return; }
    const l = LIGHTS[p.picked];
    const story = stageOf(l.id);
    const how = (s: Search): string => l.reach[s] === null ? 'not found' : `found after ${l.reach[s]!.toFixed(0)} km`;
    one.innerHTML = `<b>Buoy ${l.id}</b>, ${l.basin}, ${day(l.start)}. It drifted ${l.km.toFixed(1)} km in ${l.hours.toFixed(0)} hours. The app was ${l.miss.toFixed(1)} km off. Search where last seen: ${how(0)}. The app: ${how(1)}.${story ? ` <a href="#${story.key && `/${story.key}`}">See its story</a>` : ''}`;

  }

  private place(rest: boolean): void {
    const { proof: p, name } = this;
    const { t } = p;
    const start = t > 1.2 && t < AT.ask;
    const l = rest && p.picked !== null ? LIGHTS[p.picked] : null;
    const at = start ? [0, 0] as const : l?.at;
    const q = at ? p.world.toScreen(at[0], at[1]) : null;
    name.style.opacity = q ? '1' : '0';
    if (!q) return;
    const text = start ? 'Last seen' : l!.id;
    if (name.textContent !== text) name.textContent = text;
    const right = q.x + 14 + name.offsetWidth < innerWidth - 8;
    name.style.transform = `translate(${(right ? q.x + 14 : q.x - 14 - name.offsetWidth).toFixed(1)}px, ${(q.y + 10).toFixed(1)}px)`;
  }

  /** Arrow keys walk through the buoys from the nearest to the farthest. */
  move(by: number): void {
    const { proof: p } = this;
    const order = LIGHTS.map((_, i) => i).sort((a, b) => LIGHTS[a].km - LIGHTS[b].km);
    const k = p.picked === null ? (by > 0 ? 0 : all - 1) : (order.indexOf(p.picked) + by + all) % all;
    p.picked = order[k];
  }
}
