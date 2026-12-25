// A made-up round for the browser tests only: tests/fixtures/sealed-fixture.json. Nothing in src/ reads it.
//   node scripts/make_sealed_fixture.ts
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';

const DAY = 86_400_000;
const T = Date.parse('2030-01-01T05:17:00Z');
const iso = (t: number): string => new Date(t).toISOString().replace('.000', '');
const cases = Array.from({ length: 12 }, (_, i) => ({
  case_id: `fixture:${i}`, platform_code: `FIXTURE${i}`, basin: 'North Pacific', t0: iso(T - 3_600_000 * (1 + (i % 3))), lat0: 10, lon0: 160 + i,
  t_target: iso(T - 3_600_000 * (1 + (i % 3)) + DAY), lat_pred: 10 + 0.02 * i, lon_pred: 160 + i + 0.03 * (i - 5), hours_utc: [], marine_stencil: {}, coastal_stencil_nulls: [], waves: null,
}));
const round = { schema: 'last-seen-round/1', round_id: '2030-01-01T05-17Z', sealed_at: iso(T), code_commit: 'fixture', config: {}, cases };
const none = { lat_true: null, lon_true: null, miss_last_seen_km: null, miss_app_km: null, found_a: null, found_b: null };
const scores = { schema: 'last-seen-score/1', round_id: round.round_id, scored_at: iso(T + DAY), cases: cases.map((c, i) => (i < 5 ? { case_id: c.case_id, status: 'scored', lat_true: 10 + 0.03 * i, lon_true: c.lon0 + 0.02 * i, miss_last_seen_km: 4 + 3 * i, miss_app_km: 1 + 2 * i, found_a: i < 3, found_b: i < 4 && i !== 1 } : { case_id: c.case_id, status: i === 11 ? 'no_fix' : 'pending', ...none })) };
const file = JSON.stringify(round);
const info = (scored: boolean): object => ({
  schema: 'last-seen-index/1', updated_at: iso(T + DAY),
  rounds: [{ round_id: round.round_id, sealed_at: round.sealed_at, t_target_min: iso(T - 3 * 3_600_000 + DAY), t_target_max: iso(T - 3_600_000 + DAY), n_cases: 12, n_scored: scored ? 5 : 0, n_pending: scored ? 6 : 12, n_no_fix: scored ? 1 : 0, status: scored ? 'partial' : 'open', seal_path: 'data/rounds/2030-01-01T05-17Z.json', score_path: scored ? 'data/scores/2030-01-01T05-17Z.json' : null, sha256: createHash('sha256').update(file).digest('hex'), attestation_url: null, proofs: [{ type: 'rfc3161', authority: 'fixture', path: 'x', time: iso(T + 5000), status: 'verified' }] }],
  totals: { n_scored: scored ? 5 : 0, found_a: scored ? 3 : 0, found_b: scored ? 3 : 0, median_miss_last_seen_km: scored ? 10 : null, median_miss_app_km: scored ? 5 : null },
});
mkdirSync(new URL('../tests/fixtures/', import.meta.url), { recursive: true });
writeFileSync(new URL('../tests/fixtures/sealed-fixture.json', import.meta.url), JSON.stringify({ note: 'fixture: made up for the tests, never shown to anybody', open: info(false), partial: info(true), file, scores }, null, 1) + '\n');
