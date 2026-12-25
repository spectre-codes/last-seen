// The samples of the search tool: made-up searches on real ocean data that is stored with the app, so they need no network.
//   node scripts/build_example.ts [name ...]   (asks Open-Meteo once for each name, writes src/data/<name>.json)
// Without a name only samples that have no file yet are fetched: the tests know the numbers of the stored ones.
import { existsSync, writeFileSync } from 'node:fs';
import { check, hoursNeeded, plan, runsFor, type Ask } from '../src/search/plan.ts';
import { fetchSea, prepareSea } from '../src/search/sea.ts';

const boat = { seen: Date.parse('2026-12-24T12:00Z'), leave: Date.parse('2026-12-25T00:00Z'), speedKmh: 15, litres: 180, litresPerHour: 8, reservePct: 20, what: 'skiff', sightKm: 2 } as const;
const SAMPLES: Record<string, Ask> = {
  example: { ...boat, lat: 24.2, lon: 66.35, harbour: [24.84, 66.97] }, // off Karachi
  galle: { ...boat, lat: 5.55, lon: 80.45, harbour: [6.03, 80.22] }, // south of Sri Lanka
  coxs: { ...boat, lat: 21.05, lon: 91.35, harbour: [21.45, 91.95] }, // Bay of Bengal, off Cox's Bazar
};
const file = (n: string): URL => new URL(`../src/data/${n}.json`, import.meta.url);
const names = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(SAMPLES).filter((n) => !existsSync(file(n)));
await Promise.all(names.map(async (name) => {
  const ask = SAMPLES[name];
  if (check(ask)) throw new Error(check(ask)!);
  const sea = await fetchSea(ask.lat, ask.lon, ask.seen, ask.seen + Math.max(96, hoursNeeded(ask)) * 3_600_000);
  const s = prepareSea(sea, ask.seen);
  const v = plan(ask, s, runsFor(ask, s));
  if (!v.ok) throw new Error(`${name}: ${v.why}`);
  writeFileSync(file(name), JSON.stringify({ ask, sea }) + '\n');
  console.log(name, '| no data at:', sea.nulls.join() || 'none', '| waves', Math.min(...sea.waves.height_m as number[]), Math.max(...sea.waves.height_m as number[]), '| wind up to', Math.max(...sea.wind.speed_ms), '|', { ...v.plan, boat: v.plan.boat.length, hit: 0, legs: v.plan.legs.length });
}));
