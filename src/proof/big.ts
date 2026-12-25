// The big test: the drifts of 2022, run through this app's own model and searches by scripts/big_test_2022.ts. Every
// number here is read from the file which that script wrote, so the page cannot say anything that did not come out.
import result from '../../data/big-test-2022/result.json';

export type Big = Pick<typeof result, 'cases' | 'last_seen' | 'app' | 'gain' | 'by_true_drift' | 'hardest'>;
const count = (n: number): string => n.toLocaleString('en-US');
/** How many drifts there are, for the label on the picture. */
export const BIG_DRIFTS = count(result.cases);
const pct = (v: number): string => `${v.toFixed(1)}%`;

/** The one quiet line under the first button. That all of these drifts are from 2022 is checked by a test. */
export const checked = (r: Big = result): string => `Checked on ${count(r.cases)} real drifts from 2022. Found ${pct(r.app.percent)}. Searching where it was last seen: ${pct(r.last_seen.percent)}.`;

/** What came out, the worst news first if there is any. */
export function verdict(r: Big): string {
  const { points, from, to } = r.gain;
  const news = to < 0 ? 'Here the app does worse than searching where they were last seen. ' : from <= 0 ? 'Here the test cannot tell the two searches apart: the 95% range of the difference includes zero. ' : '';
  return `${news}Searching where they were last seen found ${count(r.last_seen.found)}, which is ${pct(r.last_seen.percent)}. The app found ${count(r.app.found)}, which is ${pct(r.app.percent)}. The difference is ${points.toFixed(1)} points (95% range ${from.toFixed(1)} to ${to.toFixed(1)}).`;
}

export function bigSection(r: Big = result): string {
  const row = (name: string, n: number, found: readonly [number, number]): string => `<tr><th scope="row">${name}</th><td>${count(n)}</td>${found.map((v, s) => `<td${v > found[1 - s] ? ' class="more"' : ''}>${count(v)}</td>`).join('')}</tr>`;
  const h = r.hardest;
  return `<section id="big" aria-labelledby="big-title">
      <h2 id="big-title">Then we tried ${count(r.cases)} drifts from 2022.</h2>
      <p>${verdict(r)}</p>
      <table>
        <thead><tr><td>Found by searching</td><th scope="col">Drifts<br>tested</th><th scope="col">Where<br>last seen</th><th scope="col">Ask<br>the app</th></tr></thead>
        <tbody>${row('All', r.cases, [r.last_seen.found, r.app.found])}</tbody>
        <tbody><tr class="by"><th colspan="4" scope="rowgroup">How far they really drifted in 24 hours</th></tr>${r.by_true_drift.map((b) => row(b.name, b.cases, [b.last_seen, b.app])).join('')}</tbody>
      </table>
      <p>${count(h.dropped)} more drifts are not in this count, because their current data has gaps. If every one of them counts as a miss for the app, it finds ${pct(h.app.percent)}, and the search where they were last seen ${pct(h.last_seen.percent)}.</p>
      <p class="fine">Buoys that had lost their deep sail, not boats. Currents after the fact, not forecasts. The search is calculated, no boat went out, and the target stands still while the boat searches. The settings were tuned on 2026 buoys and not changed for 2022.</p>
      <p class="fine">Data: NOAA Global Drifter Program, hourly, v2.01.1. Currents: MeteoFrance SMOC through Open-Meteo, CC BY 4.0.</p>
    </section>`;
}
