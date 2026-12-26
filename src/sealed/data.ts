// Predictions made in advance. They live in a repository of their own, so that nobody can change them here. This module
// reads them live, checks their form and their fingerprint, and never fills a gap. Only when nothing can be loaded, it
// takes the copy that was stored with this page, checks it in the same way, and says so.
import { latlonToXyKm } from '../model/geo.ts';
import type { Pt } from '../model/track.ts';

/** Set only by `SEALED_LOCAL=1 npm run dev`, never in a build: reads a copy on this computer instead. */
declare const __SEALED_LOCAL__: boolean;
export const LOCAL: boolean = __SEALED_LOCAL__;
export const REPO = 'https://github.com/spectre-codes/last-seen-sealed';
const BASE = LOCAL ? `${import.meta.env.BASE_URL}sealed-local/` : 'https://raw.githubusercontent.com/spectre-codes/last-seen-sealed/main/';
/** The same files, byte for byte, as they stood when scripts/copy_sealed.ts was last run. */
export const STORED = `${import.meta.env.BASE_URL}sealed/`;

export interface Proof { type: string; authority: string; time: string; status: string }
export interface RoundInfo {
  round_id: string; sealed_at: string; t_target_min: string | null; t_target_max: string | null;
  n_cases: number; n_scored: number; n_pending: number; n_no_fix: number; status: 'open' | 'partial' | 'scored';
  seal_path: string; score_path: string | null; sha256: string; attestation_url: string | null; proofs?: Proof[];
}
export interface Totals { n_scored: number; found_a: number; found_b: number; median_miss_last_seen_km: number | null; median_miss_app_km: number | null }
export interface SealedCase { case_id: string; platform_code: string; basin: string; t0: string; lat0: number; lon0: number; t_target: string; lat_pred: number; lon_pred: number }
export interface Score { case_id: string; status: 'scored' | 'pending' | 'no_fix'; lat_true: number | null; lon_true: number | null; miss_last_seen_km: number | null; miss_app_km: number | null; found_a: boolean | null; found_b: boolean | null }

/** One sealed buoy, km east and north of its last known position. */
export interface Sealed {
  id: string; case: SealedCase; pred: Pt;
  /** Only when the answer is in. */
  score: { truth: Pt; missSeen: number; missApp: number; foundSeen: boolean; foundApp: boolean } | null;
  status: Score['status'];
}
export interface Sheet { updated: string; rounds: RoundInfo[]; totals: Totals; round: RoundInfo; cases: Sealed[]; fingerprint: string; same: boolean; stored: boolean }
export class NoRounds extends Error {}

type Obj = Record<string, unknown>;
const fail = (what: string): never => { throw new NoRounds(`form:${what}`); };
const obj = (v: unknown, at: string): Obj => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : fail(at));
const list = (v: unknown, at: string): unknown[] => (Array.isArray(v) ? v : fail(at));
const text = (o: Obj, k: string): string => (typeof o[k] === 'string' && o[k] !== '' ? (o[k] as string) : fail(k));
const time = (o: Obj, k: string): string => (Number.isFinite(Date.parse(text(o, k))) ? (o[k] as string) : fail(k));
const num = (o: Obj, k: string, lo = -Infinity, hi = Infinity): number => (typeof o[k] === 'number' && Number.isFinite(o[k]) && (o[k] as number) >= lo && (o[k] as number) <= hi ? (o[k] as number) : fail(k));
const count = (o: Obj, k: string): number => (Number.isInteger(num(o, k, 0)) ? (o[k] as number) : fail(k));
const maybe = <T>(o: Obj, k: string, f: (o: Obj, k: string) => T): T | null => (o[k] === null || o[k] === undefined ? null : f(o, k));
const flag = (o: Obj, k: string): boolean => (typeof o[k] === 'boolean' ? (o[k] as boolean) : fail(k));

export function readIndex(v: unknown): { updated: string; rounds: RoundInfo[]; totals: Totals } {
  const o = obj(v, 'index');
  if (o.schema !== 'last-seen-index/1') fail('index schema');
  const t = obj(o.totals, 'totals');
  const rounds = list(o.rounds, 'rounds').map((x): RoundInfo => {
    const r = obj(x, 'round');
    const status = text(r, 'status');
    if (!['open', 'partial', 'scored'].includes(status)) fail('status');
    if (!/^[0-9a-f]{64}$/.test(text(r, 'sha256'))) fail('sha256');
    for (const k of ['seal_path', 'score_path']) if (r[k] != null && !/^data\/(rounds|scores)\/[\w.-]+\.json$/.test(text(r, k))) fail(k);
    const out: RoundInfo = {
      round_id: text(r, 'round_id'), sealed_at: time(r, 'sealed_at'), t_target_min: maybe(r, 't_target_min', time), t_target_max: maybe(r, 't_target_max', time),
      n_cases: count(r, 'n_cases'), n_scored: count(r, 'n_scored'), n_pending: count(r, 'n_pending'), n_no_fix: count(r, 'n_no_fix'), status: status as RoundInfo['status'],
      seal_path: text(r, 'seal_path'), score_path: maybe(r, 'score_path', text), sha256: text(r, 'sha256'), attestation_url: maybe(r, 'attestation_url', text),
      proofs: (r.proofs === undefined ? [] : list(r.proofs, 'proofs')).map((p) => { const q = obj(p, 'proof'); return { type: text(q, 'type'), authority: text(q, 'authority'), time: time(q, 'time'), status: text(q, 'status') }; }),
    };
    if (out.n_scored + out.n_pending + out.n_no_fix !== out.n_cases) fail('counts');
    return out;
  });
  return { updated: time(o, 'updated_at'), rounds, totals: { n_scored: count(t, 'n_scored'), found_a: count(t, 'found_a'), found_b: count(t, 'found_b'), median_miss_last_seen_km: maybe(t, 'median_miss_last_seen_km', num), median_miss_app_km: maybe(t, 'median_miss_app_km', num) } };
}

export function readRound(v: unknown, info: RoundInfo): SealedCase[] {
  const o = obj(v, 'round file');
  if (o.schema !== 'last-seen-round/1' || o.round_id !== info.round_id || o.sealed_at !== info.sealed_at) fail('round file');
  const sealed = Date.parse(info.sealed_at);
  const cases = list(o.cases, 'cases').map((x): SealedCase => {
    const c = obj(x, 'case');
    const out = { case_id: text(c, 'case_id'), platform_code: text(c, 'platform_code'), basin: text(c, 'basin'), t0: time(c, 't0'), lat0: num(c, 'lat0', -90, 90), lon0: num(c, 'lon0', -180, 180), t_target: time(c, 't_target'), lat_pred: num(c, 'lat_pred', -90, 90), lon_pred: num(c, 'lon_pred', -180, 180) };
    // A prediction counts only if it was sealed before its answer existed.
    if (Date.parse(out.t_target) <= sealed) fail('sealed too late');
    return out;
  });
  if (cases.length !== info.n_cases) fail('number of cases');
  return cases;
}

export function readScores(v: unknown, info: RoundInfo): Map<string, Score> {
  const o = obj(v, 'score file');
  if (o.schema !== 'last-seen-score/1' || o.round_id !== info.round_id) fail('score file');
  return new Map(list(o.cases, 'scores').map((x) => {
    const c = obj(x, 'score');
    const status = text(c, 'status') as Score['status'];
    if (!['scored', 'pending', 'no_fix'].includes(status)) fail('score status');
    const s: Score = status === 'scored'
      ? { case_id: text(c, 'case_id'), status, lat_true: num(c, 'lat_true', -90, 90), lon_true: num(c, 'lon_true', -180, 180), miss_last_seen_km: num(c, 'miss_last_seen_km', 0), miss_app_km: num(c, 'miss_app_km', 0), found_a: flag(c, 'found_a'), found_b: flag(c, 'found_b') }
      : { case_id: text(c, 'case_id'), status, lat_true: null, lon_true: null, miss_last_seen_km: null, miss_app_km: null, found_a: null, found_b: null };
    return [s.case_id, s] as const;
  }));
}

export function join(cases: readonly SealedCase[], scores: ReadonlyMap<string, Score>): Sealed[] {
  return cases.map((c) => {
    const s = scores.get(c.case_id);
    const xy = (lat: number, lon: number): Pt => latlonToXyKm(lat, lon, c.lat0, c.lon0);
    return {
      id: c.platform_code, case: c, pred: xy(c.lat_pred, c.lon_pred), status: s?.status ?? 'pending',
      score: s?.status === 'scored' ? { truth: xy(s.lat_true!, s.lon_true!), missSeen: s.miss_last_seen_km!, missApp: s.miss_app_km!, foundSeen: s.found_a!, foundApp: s.found_b! } : null,
    };
  });
}

/** Which round to show: the newest one that has answers; if none has, the newest one. By rule, not by how it looks. */
export const pick = (rounds: readonly RoundInfo[]): RoundInfo | undefined => {
  const by = [...rounds].sort((a, b) => Date.parse(b.sealed_at) - Date.parse(a.sealed_at));
  return by.find((r) => r.n_scored > 0) ?? by[0];
};

async function get(url: string): Promise<ArrayBuffer> {
  const r = await fetch(url, { cache: 'no-cache', signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (!r?.ok) throw new NoRounds('load');
  return r.arrayBuffer();
}
const json = (b: ArrayBuffer): unknown => { try { return JSON.parse(new TextDecoder().decode(b)); } catch { return fail('json'); } };

async function read(from: string, id?: string): Promise<Sheet> {
  const index = readIndex(json(await get(`${from}data/index.json`)));
  const round = index.rounds.find((r) => r.round_id === id) ?? pick(index.rounds);
  if (!round) throw new NoRounds('none');
  const [file, marks] = await Promise.all([get(from + round.seal_path), round.score_path ? get(from + round.score_path) : null]);
  const fingerprint = [...new Uint8Array(await crypto.subtle.digest('SHA-256', file))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const cases = join(readRound(json(file), round), marks ? readScores(json(marks), round) : new Map());
  return { ...index, round, cases, fingerprint, same: fingerprint === round.sha256, stored: from === STORED };
}

/** The live files. The stored copy only if they cannot be loaded, never to hide that they have another form. */
export const load = (id?: string): Promise<Sheet> => read(BASE, id).catch((e: unknown) => {
  if (LOCAL || !(e instanceof NoRounds && e.message === 'load')) throw e;
  return read(STORED, id);
});
