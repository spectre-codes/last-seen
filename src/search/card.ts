// The card for the boat: one page, English on the left, Urdu on the right, every number once between them.
import '@fontsource/noto-nastaliq-urdu/arabic-400.css';
import '@fontsource/noto-nastaliq-urdu/arabic-700.css';
import { leeway } from './leeway.ts';
import { deg, magnetic } from './north.ts';
import type { Search } from './tale.ts';
import { show } from './position.ts';
import { clock, minutes, zone } from './words.ts';
import type { Pt } from '../model/track.ts';

/** The card's sentences, English and Urdu side by side. */
export const SAYS = {
  title: ['Search card', 'تلاش کا کارڈ'],
  call: ['Call the coast guard or rescue service first. This is a student project and has never been tested on a real missing boat.', 'سب سے پہلے کوسٹ گارڈ یا ریسکیو سروس کو اطلاع دیں۔ یہ ایک طالب علم کا پروجیکٹ ہے اور کسی حقیقی گمشدہ کشتی پر کبھی آزمایا نہیں گیا۔'],
  example: ['Example. Not a real incident.', 'مثال۔ یہ حقیقی واقعہ نہیں ہے۔'],
  what: ['Missing', 'کیا گم ہے'],
  seen: ['Last seen', 'آخری بار یہاں دیکھا گیا'],
  one: ['1. Go here by GPS', '1۔ جی پی ایس سے یہاں جائیں'],
  leave: ['Leave harbour', 'بندرگاہ سے روانگی'],
  way: ['From harbour, straight', 'بندرگاہ سے سیدھا فاصلہ'],
  arrive: ['Be there at', 'وہاں پہنچنے کا وقت'],
  two: ['2. Then steer by compass and clock, not by GPS', '2۔ پھر جی پی ایس نہیں، قطب نما اور گھڑی سے چلیں'],
  why: ['The water carries you and the missing boat alike. Steered by compass, your search moves with it.', 'پانی آپ کو اور گمشدہ کشتی کو ایک ساتھ بہاتا ہے۔ قطب نما سے چلیں تو آپ کی تلاش اس کے ساتھ ساتھ چلتی ہے۔'],
  speed: ['Keep this speed', 'یہی رفتار رکھیں'],
  look: ['Look to both sides', 'دونوں طرف دیکھیں'],
  leg: ['Leg', 'مرحلہ'],
  compass: ['Compass', 'قطب نما'],
  true: ['True', 'حقیقی سمت'],
  minutes: ['Minutes', 'منٹ'],
  until: ['Until', 'کب تک'],
  three: ['3. Turn home, found or not', '3۔ کشتی ملے یا نہ ملے، واپس مڑیں'],
  homeAt: ['Turn home at', 'واپس مڑنے کا وقت'],
  home: ['To the harbour, straight', 'بندرگاہ تک سیدھا فاصلہ'],
  sunset: ['Sunset', 'سورج غروب ہونے کا وقت'],
  back: ['Back at', 'واپس پہنچنے کا وقت'],
  fuel: ['Fuel for all this', 'اس سب کا ایندھن'],
  keep: ['Stays in the tank', 'ٹینک میں بچا رہے'],
  waves: ['Waves on the way', 'راستے میں لہریں'],
  safe: ['This does not say that it is safe to go.', 'اس کا مطلب یہ نہیں کہ جانا محفوظ ہے۔'],
  straight: ['Straight lines may cross land or shallow water. Use your own chart.', 'سیدھی لکیر خشکی یا کم گہرے پانی سے گزر سکتی ہے۔ اپنا نقشہ دیکھیں۔'],
  untested: ['Wind rates are published. This combination has not been tested on real boats.', 'ہوا کے اثر کے اعداد شائع شدہ ہیں، مگر یہ طریقہ حقیقی کشتیوں پر آزمایا نہیں گیا۔'],
  weak: ['Near the coast the current data is weak here.', 'ساحل کے قریب یہاں پانی کے بہاؤ کا ڈیٹا کمزور ہے۔'],
} as const;
type Key = keyof typeof SAYS;

const en = (k: Key): string => `<span lang="en">${SAYS[k][0]}</span>`;
const ur = (k: Key): string => `<span lang="ur" dir="rtl">${SAYS[k][1]}</span>`;
const row = (k: Key, v: string): string => `<div class="row"><dt>${en(k)}</dt><dd dir="ltr">${v}</dd><dt>${ur(k)}</dt></div>`;
const both = (k: Key, tag = 'p', cls = ''): string => `<${tag} class="both ${cls}">${en(k)}${ur(k)}</${tag}>`;

export interface CardFacts { decl: number; waves: string; example: boolean; weak: boolean; sunset: number | null }

/** A drawing of the way over the ground: harbour, last seen, the pattern as the water carries it. */
function drawing(s: Search, harbour: Pt): string {
  const p = s.plan;
  const pts: Pt[] = [[0, 0], harbour, ...p.boat.map(([, x, y]): Pt => [x, y])];
  const [x0, x1] = [Math.min(...pts.map((q) => q[0])), Math.max(...pts.map((q) => q[0]))];
  const [y0, y1] = [Math.min(...pts.map((q) => q[1])), Math.max(...pts.map((q) => q[1]))];
  const size = Math.max(x1 - x0, y1 - y0, 10);
  const [pad, k] = [30, 300 / size];
  const [w, h] = [(x1 - x0) * k + 2 * pad + 70, (y1 - y0) * k + 2 * pad];
  const at = ([x, y]: Pt): string => `${(pad + (x - x0) * k).toFixed(1)},${(pad + (y1 - y) * k).toFixed(1)}`;
  const mark = (q: Pt, name: string, dy: number): string => { const [x, y] = at(q).split(',').map(Number); return `<circle cx="${x}" cy="${y}" r="3.4"/><text x="${x + 7}" y="${y + dy}">${name}</text>`; };
  const bar = [5, 10, 20, 50, 100].filter((b) => b * k < 90).at(-1) ?? 5;
  return `<svg viewBox="0 0 ${w.toFixed(0)} ${h.toFixed(0)}" role="img" aria-label="The way over the ground, north up"><polyline points="${p.boat.map(([, x, y]) => at([x, y])).join(' ')}"/><polyline class="home" points="${at([p.boat.at(-1)![1], p.boat.at(-1)![2]])} ${at(harbour)}"/>${mark(harbour, 'Harbour', 4)}${mark([0, 0], 'Last seen', -6)}<path d="M${pad},${h - 9}h${(bar * k).toFixed(1)}"/><text x="${pad + bar * k + 6}" y="${h - 5}">${bar} km, north up</text></svg>`;
}

export function card(s: Search, f: CardFacts, harbour: Pt): string {
  const { ask: a, plan: p } = s;
  const when = (h: number): string => clock(a.seen + h * 3_600_000);
  const what = leeway(a.what);
  let run = p.arriveH;
  const legs = p.legs.map((l, i) => {
    run += l.minutes / 60;
    return `<tr><td>${i + 1}</td><td><b>${deg(magnetic(l.trueDeg, f.decl))}</b></td><td>${deg(l.trueDeg)}</td><td><b>${Math.round(l.minutes)}</b></td><td>${clock(a.seen + run * 3_600_000, true)}</td></tr>`;
  });
  const cols = legs.length > 14 ? 2 : 1;
  const per = Math.ceil(legs.length / cols);
  const head = `<thead><tr>${(['leg', 'compass', 'true', 'minutes', 'until'] as const).map((k) => `<th scope="col">${en(k)}${ur(k)}</th>`).join('')}</tr></thead>`;
  return `
  <header>${both('title', 'h1')}${f.example ? both('example', 'p', 'strong') : ''}${both('call', 'p', 'strong')}</header>
  <dl>
    <div class="row"><dt>${en('what')}</dt><dd><span lang="en">${what.name}</span> <span lang="ur" dir="rtl">${what.urdu}</span></dd><dt>${ur('what')}</dt></div>
    ${row('seen', `${show(a.lat, a.lon)}<br>${clock(a.seen)}`)}
  </dl>
  ${both('one', 'h2')}
  <dl>
    ${row('one', `<b class="big">${show(...p.startLatLon)}</b>`).replace(en('one'), '').replace(ur('one'), '')}
    ${row('leave', when(p.leaveH))}
    ${row('way', `${p.outKm.toFixed(0)} km, ${en('compass')} ${deg(magnetic(p.outDeg, f.decl))} (${deg(p.outDeg)} ${en('true')})`)}
    ${row('arrive', `<b>${when(p.arriveH)}</b>`)}
  </dl>
  ${both('two', 'h2')}${both('why')}
  <dl>${row('speed', `${a.speedKmh} km/h`)}${row('look', `${a.sightKm} km`)}${f.sunset ? row('sunset', clock(f.sunset)) : ''}</dl>
  <div class="legs">${Array.from({ length: cols }, (_, c) => `<table>${head}<tbody>${legs.slice(c * per, (c + 1) * per).join('')}</tbody></table>`).join('')}${cols === 1 ? drawing(s, harbour) : ''}</div>
  ${both('three', 'h2')}
  <dl>
    ${row('homeAt', `<b>${when(p.endH)}</b>`)}
    ${row('home', `${p.homeKm.toFixed(0)} km, ${en('compass')} ${deg(magnetic(p.homeDeg, f.decl))} (${deg(p.homeDeg)} ${en('true')})`)}
    ${row('back', when(p.homeH))}
    ${row('fuel', `${Math.ceil(p.litres)} L`)}${row('keep', `${Math.floor(a.litres - p.litres)} L`)}
    ${f.waves ? row('waves', f.waves) : ''}
  </dl>
  ${both('safe')}${both('straight')}${what.key === 'buoy' ? '' : both('untested')}${f.weak ? both('weak') : ''}
  <footer lang="en">Times: ${zone(a.seen)}. Magnetic north lies ${Math.abs(f.decl).toFixed(1)}° ${f.decl < 0 ? 'west' : 'east'} of true north here (World Magnetic Model). Search ${minutes((p.endH - p.arriveH) * 60)}, ${p.searchKm.toFixed(0)} km. Currents, wind and waves: Open-Meteo, CC BY 4.0. Last Seen, a student project.</footer>`;
}
