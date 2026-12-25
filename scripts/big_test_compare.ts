// About the old big test in data/big-test/, which used a rewrite of the app. The app's own run is big_test_2022.ts.
// Does the "app" column of the big test come from the same model as this app? It feeds the currents of the 24 reference
// cases to our drift model with its locked settings and compares with app_dx_km / app_dy_km in test_points.csv.
//   node scripts/big_test_compare.ts        Allowed: 0.05 km. Result on 25 Dec 2026: none of the 24 agrees.
// The second column repeats it with the blend of the five current points that the big test used. That one agrees, so the
// blend is the whole difference: ours goes straight from the centre to the nearer point and stops there; theirs takes the
// slope between the two outer points and runs on to one and a half times their distance.
import { readFileSync } from 'node:fs';
import { LOCKED, integrateDrift, interpTime, type Node, type PreparedCase } from '../src/model/drift.ts';

const read = (f: string): string => readFileSync(new URL(`../data/big-test/${f}`, import.meta.url), 'utf8');
interface Ref { buoy: string; start_utc: string; lat0: number; lon0: number; u: number[][]; v: number[][] }
const TAGS = ['C', 'N', 'S', 'E', 'W'] as const;
const D = 0.35 * 111.32;
const AT = [[0, 0], [0, D], [0, -D], [D, 0], [-D, 0]];
const [head, ...lines] = read('test_points.csv').trim().split(/\r?\n/).map((l) => l.split(','));
const at = (c: string): number => head.indexOf(c);

function theirs(p: PreparedCase): [number, number] {
  const n = p.nodes as Record<(typeof TAGS)[number], Node>;
  const lim = (v: number): number => Math.max(-1.5, Math.min(1.5, v / D));
  const cur = (x: number, y: number, t: number): number[] => (['u', 'v'] as const).map((k) => { const [c, a, b, e, w] = TAGS.map((g) => interpTime(n[g][k], t)); return LOCKED.alphaC * (c + ((e - w) / 2) * lim(x) + ((a - b) / 2) * lim(y)); });
  let [x, y] = [0, 0];
  for (let k = 0; k < 48; k++) {
    const [u, v] = cur(x, y, k / 2);
    const [a, b] = cur(x + u / 4, y + v / 4, k / 2 + 0.25);
    [x, y] = [x + a / 2, y + b / 2];
  }
  return [x, y];
}
const out = (JSON.parse(read('reference_cases.json')) as { cases: Ref[] }).cases.map((c) => {
  const row = lines.find((l) => l[at('buoy')] === String(c.buoy) && l[at('start_utc')] === c.start_utc)!;
  const ms = (a: number[]): Float64Array => Float64Array.from(a, (v) => v * 3.6);
  const nodes = Object.fromEntries(TAGS.map((t, i) => [t, { x: AT[i][0], y: AT[i][1], u: ms(c.u[i]), v: ms(c.v[i]) }])) as unknown as PreparedCase['nodes'];
  const p: PreparedCase = { lat0: c.lat0, lon0: c.lon0, tStartH: 0, tEndH: 24, nodes };
  const off = ([x, y]: [number, number]): number => +Math.hypot(x - +row[at('app_dx_km')], y - +row[at('app_dy_km')]).toFixed(3);
  return { buoy: c.buoy, start: c.start_utc.slice(0, 10), 'our model, km off': off(integrateDrift(p)), 'their blend, km off': off(theirs(p)) };
});
console.table(out);
for (const k of ['our model, km off', 'their blend, km off'] as const) {
  const v = out.map((o) => o[k]).sort((a, b) => a - b);
  console.log(`${k}: ${v.filter((x) => x <= 0.05).length} of ${v.length} within 0.05, middle ${((v[11] + v[12]) / 2).toFixed(2)}, largest ${v.at(-1)}`);
}
