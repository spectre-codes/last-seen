import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

vi.stubGlobal('__SEALED_LOCAL__', false);
const { join, pick, readIndex, readRound, readScores } = await import('../../src/sealed/data.ts');
const { openBuoy, says } = await import('../../src/sealed/page.ts').catch(() => ({ openBuoy: null, says: null }));
const fx = JSON.parse(readFileSync(new URL('../fixtures/sealed-fixture.json', import.meta.url), 'utf8')) as { open: object; partial: { rounds: object[] }; file: string; scores: { cases: object[] } };
const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

describe('sealed rounds', () => {
  const index = readIndex(fx.partial);
  const info = index.rounds[0];
  it('reads a round with some answers in', () => {
    const c = join(readRound(JSON.parse(fx.file), info), readScores(fx.scores, info));
    expect(c).toHaveLength(12);
    expect(c.filter((k) => k.score)).toHaveLength(5);
    expect(c.filter((k) => k.score?.foundApp)).toHaveLength(3);
    expect(c[7].status).toBe('pending');
    expect(c[11].status).toBe('no_fix');
    expect(c[5].pred[0]).toBeCloseTo(0, 6);
    expect(c[5].pred[1]).toBeCloseTo(11.11, 1);
  });
  it('shows nothing it does not understand', () => {
    const bad = (f: (v: { schema: string; rounds: Record<string, unknown>[] }) => void) => () => { const v = copy(fx.partial) as never; f(v); readIndex(v); };
    expect(bad((v) => { v.schema = 'other'; })).toThrow('form');
    expect(bad((v) => { v.rounds[0].n_scored = 6; })).toThrow('counts');
    expect(bad((v) => { v.rounds[0].sha256 = 'x'; })).toThrow('sha256');
    expect(bad((v) => { v.rounds[0].seal_path = '../../elsewhere.json'; })).toThrow('seal_path');
    expect(bad((v) => { v.rounds[0].status = 'won'; })).toThrow('status');
    expect(() => readIndex(null)).toThrow('form');
  });
  it('refuses a round that was sealed after an answer existed, or with cases missing', () => {
    const late = JSON.parse(fx.file) as { cases: { t_target: string }[] };
    late.cases[3].t_target = '2030-01-01T05:00:00Z';
    expect(() => readRound(late, info)).toThrow('sealed too late');
    const short = JSON.parse(fx.file) as { cases: unknown[] };
    short.cases.pop();
    expect(() => readRound(short, info)).toThrow('number of cases');
  });
  it('a scored case needs all its numbers', () => {
    const s = copy(fx.scores) as { cases: Record<string, unknown>[] };
    s.cases[0].miss_app_km = null;
    expect(() => readScores(s, info)).toThrow('miss_app_km');
  });
  it('picks by rule: the newest with answers, else the newest', () => {
    const r = (id: string, n: number) => ({ ...info, round_id: id, sealed_at: `2030-01-0${id}T00:00:00Z`, n_scored: n });
    expect(pick([r('1', 5), r('2', 1), r('3', 0)])!.round_id).toBe('2');
    expect(pick([r('1', 0), r('3', 0), r('2', 0)])!.round_id).toBe('3');
    expect(pick([])).toBeUndefined();
  });
  it('the buoy to guess is the one whose answer comes last, and none once all days are over', () => {
    if (!openBuoy || !says) return; // the page needs a browser; covered there
    const c = join(readRound(JSON.parse(fx.file), info), new Map());
    expect(openBuoy(c, Date.parse('2030-01-01T06:00Z'))).toBe(0);
    expect(openBuoy(c, Date.parse('2030-01-03T00:00Z'))).toBeNull();
    expect(says([10, 10])).toBe('14.1 km north-east');
  });
  it('nothing in src reads the fixture', () => {
    const walk = (d: URL): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(new URL(`${e.name}/`, d)) : [readFileSync(new URL(e.name, d), 'utf8')]));
    expect(walk(new URL('../../src/', import.meta.url)).filter((t) => /fixture/i.test(t))).toEqual([]);
  });
  it('the copy stored with the page: every file is there, the fingerprints are right, and the first round is scored', () => {
    const at = new URL('../../public/sealed/', import.meta.url);
    const stored = readIndex(JSON.parse(readFileSync(new URL('data/index.json', at), 'utf8')));
    const all = stored.rounds.map((r) => {
      const b = readFileSync(new URL(r.seal_path, at));
      expect(createHash('sha256').update(b).digest('hex')).toBe(r.sha256);
      const c = join(readRound(JSON.parse(b.toString()), r), r.score_path ? readScores(JSON.parse(readFileSync(new URL(r.score_path, at), 'utf8')), r) : new Map());
      expect(c.filter((k) => k.score)).toHaveLength(r.n_scored);
      return { id: r.round_id, n: c.length, scored: r.n_scored, seen: c.filter((k) => k.score?.foundSeen).length, app: c.filter((k) => k.score?.foundApp).length };
    });
    expect(all.find((r) => r.id === '2026-12-24T19-47Z')).toEqual({ id: '2026-12-24T19-47Z', n: 105, scored: 105, seen: 32, app: 48 });
    expect(pick(stored.rounds)!.n_scored).toBeGreaterThan(0);
  });
  // The real files, when the other repo lies next to this one. Read only.
  const home = new URL('../../../last-seen-sealed/data/', import.meta.url);
  it.skipIf(!existsSync(home))('the real rounds next door can be read, and their fingerprints are right', () => {
    const real = readIndex(JSON.parse(readFileSync(new URL('index.json', home), 'utf8')));
    for (const r of real.rounds) {
      const b = readFileSync(new URL(`../${r.seal_path}`, home));
      expect(createHash('sha256').update(b).digest('hex')).toBe(r.sha256);
      const c = join(readRound(JSON.parse(b.toString()), r), r.score_path ? readScores(JSON.parse(readFileSync(new URL(`../${r.score_path}`, home), 'utf8')), r) : new Map());
      expect(c.filter((k) => k.score)).toHaveLength(r.n_scored);
      console.log(r.round_id, c.length, 'buoys,', r.n_scored, 'scored; farthest predicted', Math.max(...c.map((k) => Math.hypot(...k.pred))).toFixed(1), 'km');
    }
  });
});
