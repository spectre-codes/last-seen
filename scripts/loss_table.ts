// Everything the README says about the results of both tests. The 173 of 2026 are worked out again at build time from the
// ocean currents; the drifts of 2022 are read from the file that big_test_2022.ts wrote (a test runs those again).
// Prints it, and stops the build if the README says anything else.
import { readFileSync } from 'node:fs';
import { evaluateBuoy, median } from '../src/model/evaluate.ts';
import type { BuoyCase } from '../src/model/drift.ts';

const root = new URL('../', import.meta.url);
const read = (f: string): string => readFileSync(new URL(f, root), 'utf8');
const all = (JSON.parse(read('data/real_buoy_dataset_2026.json')) as { test: BuoyCase[] }).test.map((c) => evaluateBuoy(c));
interface Share { found: number; percent: number }
const big = JSON.parse(read('data/big-test-2022/result.json')) as {
  cases: number; last_seen: Share; app: Share; gain: { points: number; from: number; to: number }; median_miss_km: { stayed: number; app: number };
  by_true_drift: { name: string; cases: number; last_seen: number; app: number }[]; hardest: { dropped: number; last_seen: Share; app: Share };
};

const seen = (of: typeof all): number => of.filter((b) => b.foundA).length;
const app = (of: typeof all): number => of.filter((b) => b.foundB).length;
const f = (v: number): string => v.toFixed(1);
const n = (v: number): string => v.toLocaleString('en-US');
const pct = (k: number, of: number): string => `${f((100 * k) / of)}%`;

/** The gain in points on the same 173 buoys, with its 95% range: only the buoys that one search found and the other did not decide it. */
export const gain = ((): { points: number; from: number; to: number } => {
  const [b, c, m] = [all.filter((r) => r.foundB && !r.foundA).length, all.filter((r) => r.foundA && !r.foundB).length, all.length];
  const [d, se] = [(b - c) / m, Math.sqrt(b + c - (b - c) ** 2 / m) / m];
  return { points: 100 * d, from: 100 * (d - 1.96 * se), to: 100 * (d + 1.96 * se) };
})();

const row = (name: string, of: number, a: number, b: number): string => `| ${name} | ${n(of)} | ${a > b ? `**${n(a)}**` : n(a)} | ${b > a ? `**${n(b)}**` : n(b)} |`;
export const table2026 = ([['Under 10 km', 0, 10], ['10 to 20 km', 10, 20], ['20 to 40 km', 20, 40], ['40 km and over', 40, Infinity]] as const).map(([name, from, to]) => {
  const of = all.filter((b) => b.driftKm >= from && b.driftKm < to);
  return row(name, of.length, seen(of), app(of));
});
export const table2022 = big.by_true_drift.map((b) => row(b.name, b.cases, b.last_seen, b.app));
const both = (name: string, of: number, a: number, b: number): string => `| ${name} | ${n(of)} | ${n(a)} (${pct(a, of)}) | **${n(b)} (${pct(b, of)})** |`;
export const results = [
  both('2026, June to December, unseen buoys', all.length, seen(all), app(all)),
  both('2022, January to October, surface buoys', big.cases, big.last_seen.found, big.app.found),
];
export const sentences = [
  `The gain is ${f(gain.points)} points in 2026 (95% range ${f(gain.from)} to ${f(gain.to)}) and ${f(big.gain.points)} points in 2022 (${f(big.gain.from)} to ${f(big.gain.to)}).`,
  `${big.hardest.dropped} more drifts of 2022 had gaps in the current data. If they all count as misses for the app, it is ${f(big.hardest.app.percent)}% against ${f(big.hardest.last_seen.percent)}%.`,
  `Median miss: ${f(median(all.map((b) => b.missKm)))} km in 2026 and ${f(big.median_miss_km.app)} km in 2022. If you assume that the buoy never moved: ${f(median(all.map((b) => b.driftKm)))} km and ${f(big.median_miss_km.stayed)} km.`,
];
/** What must stand in the README, word for word. The tables as whole blocks, so no row can move into the wrong one. */
export const must = [results.join('\n'), table2026.join('\n'), table2022.join('\n'), ...sentences];

if (process.argv[1]?.endsWith('loss_table.ts')) {
  console.log(['Test | Drifts | Where last seen | The app', ...results, '', 'How far they really drifted, 2026', ...table2026, '', 'How far they really drifted, 2022', ...table2022, '', ...sentences].join('\n'));
  const text = read('README.md');
  const wrong = must.filter((l) => !text.includes(l));
  if (wrong.length) { console.error('\nSTOP. The README does not say:\n' + wrong.join('\n')); process.exit(1); }
}
