// The last sentence of a film, in all of its outcomes.
import { expect, test } from 'vitest';
import type { Answer, Verdict } from '../../src/story/answer.ts';
import { verdict } from '../../src/story/verdict.ts';

const meta = { id: '1', start: '2026-06-01T00:00:00Z', end: '2026-06-02T00:00:00Z', shiftH: 0 };
const found = (f: boolean): Verdict => ({ found: f }) as Verdict;
/** What the page says after the two distances. */
const said = (app: boolean, last: boolean, mine: Verdict | null = null): string =>
  verdict({ driftKm: 60, missKm: 5, app: found(app), aroundLastSeen: found(last) } as Answer, meta, mine).match(/ off and (.*?)<small>/)![1];

test('against a search where it was last seen', () => {
  expect(said(true, false)).toBe('found it. A search where it was last seen would have missed it.');
  expect(said(false, false)).toBe('missed it. A search where it was last seen would have missed it too.');
  expect(said(true, true)).toBe('found it. A search where it was last seen would have found it too.');
  expect(said(false, true)).toBe('missed it. A search where it was last seen would have found it.');
});

test('against a search of your own', () => {
  expect(said(true, false, found(true))).toBe('found it. You found it too.');
  expect(said(true, false, found(false))).toBe('found it. You did not.');
  expect(said(false, false, found(true))).toBe('missed it. You found it.');
  expect(said(false, false, found(false))).toBe('missed it. You missed it too.');
});
