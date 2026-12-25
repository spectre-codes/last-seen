// The example the search tool opens with: made up, off Karachi, on real ocean data that is stored with the app.
//   node scripts/build_example.ts   (asks Open-Meteo once, writes src/data/example.json)
import { writeFileSync } from 'node:fs';
import { check, hoursNeeded, plan, runsFor, type Ask } from '../src/search/plan.ts';
import { fetchSea, prepareSea } from '../src/search/sea.ts';

const ask: Ask = { lat: 24.2, lon: 66.35, seen: Date.parse('2026-12-24T12:00Z'), leave: Date.parse('2026-12-25T00:00Z'), harbour: [24.84, 66.97], speedKmh: 15, litres: 180, litresPerHour: 8, reservePct: 20, what: 'skiff', sightKm: 2 };
if (check(ask)) throw new Error(check(ask)!);
const sea = await fetchSea(ask.lat, ask.lon, ask.seen, ask.seen + Math.max(96, hoursNeeded(ask)) * 3_600_000);
writeFileSync(new URL('../src/data/example.json', import.meta.url), JSON.stringify({ ask, sea }) + '\n');
const s = prepareSea(sea, ask.seen);
const v = plan(ask, s, runsFor(ask, s));
console.log('no data at:', sea.nulls.join() || 'none', '| hours', s.hours, '| waves', Math.min(...sea.waves.height_m as number[]), Math.max(...sea.waves.height_m as number[]), '| wind', Math.max(...sea.wind.speed_ms));
console.log(v.ok ? { ...v.plan, boat: v.plan.boat.length, hit: 0, legs: v.plan.legs.length } : v.why);
