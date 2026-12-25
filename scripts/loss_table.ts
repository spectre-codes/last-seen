// Where the app wins and where it loses, worked out at build time from the ocean currents of the 173 buoys, with the 95%
// ranges. Prints it, and stops the build if the README says anything else.
import { readFileSync } from 'node:fs';
import { evaluateBuoy } from '../src/model/evaluate.ts';
import type { BuoyCase } from '../src/model/drift.ts';

const root = new URL('../', import.meta.url);
const read = (f: string): string => readFileSync(new URL(f, root), 'utf8');
const all = (JSON.parse(read('data/real_buoy_dataset_2026.json')) as { test: BuoyCase[] }).test.map((c) => evaluateBuoy(c));

export const rows = ([['Under 10 km', 0, 10], ['10 to 20 km', 10, 20], ['Over 20 km', 20, Infinity], ['All', 0, Infinity]] as const).map(([name, from, to]) => {
  const of = all.filter((b) => b.driftKm >= from && b.driftKm < to);
  return [name, of.length, of.filter((b) => b.foundA).length, of.filter((b) => b.foundB).length] as const;
});
/** 95% range of a share, by Wilson's formula, in percent. */
export const range = (k: number, n: number): [number, number] => {
  const [z, p] = [1.96, k / n];
  const [m, w] = [p + (z * z) / (2 * n), z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))];
  return [(100 * (m - w)) / (1 + (z * z) / n), (100 * (m + w)) / (1 + (z * z) / n)];
};
/** The gain in points on the same buoys, with its 95% range: only the buoys that one search found and the other did not decide it. */
export const gain = ((): { points: number; from: number; to: number; appOnly: number; seenOnly: number } => {
  const [b, c, n] = [all.filter((r) => r.foundB && !r.foundA).length, all.filter((r) => r.foundA && !r.foundB).length, all.length];
  const [d, se] = [(b - c) / n, Math.sqrt(b + c - (b - c) ** 2 / n) / n];
  return { points: 100 * d, from: 100 * (d - 1.96 * se), to: 100 * (d + 1.96 * se), appOnly: b, seenOnly: c };
})();
const bold = (a: number, b: number): [string, string] => [a > b ? `**${a}**` : String(a), b > a ? `**${b}**` : String(b)];
export const lines = rows.map(([name, n, a, b]) => `| ${name} | ${n} | ${bold(a, b).join(' | ')} |`);
const f = (v: number): string => v.toFixed(1);
export const headline = `${rows[3][3]} of ${all.length} is ${f((100 * rows[3][3]) / all.length)}% (95% range ${range(rows[3][3], all.length).map(f).join(' to ')}), ${rows[3][2]} of ${all.length} is ${f((100 * rows[3][2]) / all.length)}% (${range(rows[3][2], all.length).map(f).join(' to ')}). The gain is ${f(gain.points)} points (${f(gain.from)} to ${f(gain.to)}).`;

if (process.argv[1]?.endsWith('loss_table.ts')) {
  console.log(['How far it really drifted | Buoys | Where last seen | The app', ...lines, headline, `Found only by the app: ${gain.appOnly}. Found only where last seen: ${gain.seenOnly}.`].join('\n'));
  const text = read('README.md');
  const wrong = [...lines, headline].filter((l) => !text.includes(l));
  if (wrong.length) { console.error('The README does not say:\n' + wrong.join('\n')); process.exit(1); }
}
