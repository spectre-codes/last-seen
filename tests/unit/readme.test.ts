// The README and the notes may only say what the data says.
import { existsSync, readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import compass from '../../src/data/compass.json';
import story from '../../src/data/story-7810887.json';
import { must } from '../../scripts/loss_table.ts';
import { LIGHTS, found, table } from '../../src/proof/field.ts';
import { solve } from '../../src/story/answer.ts';

vi.stubGlobal('__SEALED_LOCAL__', false);
const readme = readFileSync(new URL('../../README.md', import.meta.url), 'utf8');
const plain = (s: string): string => s.replace(/<li>/g, '\n').replace(/<[^>]+>/g, '');

it('the tables and results in the README are the ones in the data', () => {
  for (const block of must) expect(readme).toContain(block);
  const by = table('expected').slice(0, 3).map((r) => [r.name, r.all, ...r.found].join(' '));
  const from = readme.indexOf('How far the model expected');
  expect([...readme.slice(from).matchAll(/^\| (Under 10 km|10 to 20 km|Over 20 km) \| (\d+) \| ([\d*]+) \| ([\d*]+) \|$/gm)].map((m) => m.slice(1).join(' ').replaceAll('*', ''))).toEqual(by);
});
it('every file and command that the README names is there', () => {
  const root = new URL('../../', import.meta.url);
  const { scripts } = JSON.parse(readFileSync(new URL('package.json', root), 'utf8')) as { scripts: Record<string, string> };
  const named = [...readme.matchAll(/npm (?:run )?(dev|test:gpu|test|build)\b/g)].map((m) => m[1]);
  expect(new Set(named)).toEqual(new Set(['dev', 'test', 'test:gpu', 'build']));
  for (const k of named) expect(scripts).toHaveProperty([k]);
  const inside = [...readme.matchAll(/`((?:data|scripts|reference|src)\/[\w./-]*)`|node (scripts\/[\w.]+)|\]\((data\/[\w-]+|CREDITS\.md)\)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
  expect(inside.length).toBeGreaterThan(6);
  for (const f of [...inside, 'data/big-test/NOTE.md', 'data/big-test-2022/cases_result.csv', 'LICENSE']) expect([f, existsSync(new URL(f, root))]).toEqual([f, true]);
});
it('no drift of 2022 started near Pakistan, as the README says', () => {
  const [head, ...rows] = readFileSync(new URL('../../data/big-test-2022/cases.csv', import.meta.url), 'utf8').trim().split('\n').map((l) => l.split(','));
  const at = (r: string[], c: string): number => +r[head.indexOf(c)];
  expect(rows.filter((r) => at(r, 'lat0') >= 20 && at(r, 'lat0') <= 26 && at(r, 'lon0') >= 58 && at(r, 'lon0') <= 70)).toEqual([]);
  expect(readme).toContain('No drift of the 2022 test started near Pakistan (20 to 26° north, 58 to 70° east)');
});
it('and so are the numbers in its sentences', () => {
  const a = solve(story.case, story.fixes as [string, number, number][]);
  expect(readme).toContain(`which drifted ${a.driftKm.toFixed(1)} km`);
  const worst = LIGHTS.reduce((a, b) => (b.miss > a.miss ? b : a));
  expect(worst.id).toBe('7810646');
  expect(readme).toContain(`it is ${worst.miss.toFixed(1)} km off, its worst miss of all`);
  expect(readme).toContain(`The app never finds ${LIGHTS.length - found(1).length} of the ${LIGHTS.length}.`);
  const atl = LIGHTS.filter((l) => l.basin === 'North Atlantic');
  expect(readme).toContain(`of the ${LIGHTS.length} it finds ${found(1, atl).length} of ${atl.length}, the simple search ${found(0, atl).length}.`);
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
