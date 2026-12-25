// The README and the notes may only say what the data says.
import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import compass from '../../src/data/compass.json';
import story from '../../src/data/story-7810887.json';
import { LIGHTS, found, table } from '../../src/proof/field.ts';
import { solve } from '../../src/story/answer.ts';

vi.stubGlobal('__SEALED_LOCAL__', false);
const readme = readFileSync(new URL('../../README.md', import.meta.url), 'utf8');
const plain = (s: string): string => s.replace(/<li>/g, '\n').replace(/<[^>]+>/g, '');

it('the tables in the README are the tables of the app', () => {
  const rows = [...readme.matchAll(/^\| (Under 10 km|10 to 20 km|Over 20 km|All) \| (\d+) \| ([\d*]+) \| ([\d*]+) \|$/gm)].map((m) => [m[1], ...m.slice(2).map((v) => +v.replaceAll('*', ''))]);
  const of = (by: 'km' | 'expected') => table(by).map((r) => [r.name, r.all, ...r.found]);
  expect(rows).toEqual([...of('km'), ...of('expected').slice(0, 3)]);
});
it('and so are the numbers in its sentences', () => {
  const a = solve(story.case, story.fixes as [string, number, number][]);
  expect(readme).toContain(`which drifted ${a.driftKm.toFixed(1)} km`);
  const worst = LIGHTS.reduce((a, b) => (b.miss > a.miss ? b : a));
  expect(worst.id).toBe('7810646');
  expect(readme).toContain(`it is ${worst.miss.toFixed(1)} km off, its worst miss of all`);
  expect(readme).toContain(`The app never finds ${LIGHTS.length - found(1).length} of the ${LIGHTS.length}.`);
  const atl = LIGHTS.filter((l) => l.basin === 'North Atlantic');
  expect(readme).toContain(`it finds ${found(1, atl).length} of ${atl.length}, the simple search ${found(0, atl).length}.`);
  expect(readme).toContain(`a pattern steered by compass finds ${compass.compass} and the same pattern on fixed GPS points ${compass.gps}.`);
  expect(LIGHTS.filter((l) => l.basin.includes('Pacific')).length).toBeGreaterThan(LIGHTS.length / 2);
});
it('no word that we agreed never to use, in the README or in the notes', async () => {
  const { notes } = await import('../../src/story/notes.ts');
  const a = solve(story.case, story.fixes as [string, number, number][]);
  const text = plain(notes(a, { id: '7810887', basin: 'Indian Ocean', start: story.case.t_start, end: story.case.t_end, sky: '2026-12-17', fixes: story.fixes.length, shiftH: 1, lon: story.case.lon0, sea: story.sea }));
  console.log(text);
  for (const t of [text, readme]) {
    expect(t).not.toMatch(/saves? lives|accurate|AI-powered|tested on real boats(?<!not (been )?tested on real boats)|forecast currents|undefined|NaN/i);
    expect(t).not.toMatch(/\bthe first (app|tool|project|system)/i);
  }
});
