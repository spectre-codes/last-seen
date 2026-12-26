// "What is real here": one page for the whole app. Every number is worked out from the data the app itself uses.
import compass from '../data/compass.json';
import example from '../data/example.json';
import { LIGHTS, TANK_KM, farthest, found, table } from '../proof/field.ts';
import { LIMIT, SEES } from '../search/plan.ts';
import { REPO } from '../sealed/data.ts';
import type { Answer, Verdict } from './answer.ts';

export interface NotesMeta { id: string; basin: string; start: string; end: string; sky: string; fixes: number; shiftH: number; lon: number; sea: { time: string; wave_height: number; wind_speed_ms: number } }
const DAY: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' };
const date = (iso: string, o: Intl.DateTimeFormatOptions): string => new Date(iso).toLocaleString('en-GB', { timeZone: 'UTC', ...o });
const link = (url: string, name: string): string => `<a href="${url}" rel="noopener">${name}</a>`;

const reach = (who: string, v: Verdict): string => v.reachKm === null ? `${who} never gets closer than ${v.closestKm.toFixed(1)} km.` : `${who} comes within 2 km after ${v.reachKm.toFixed(0)} km.`;
/** The time of day by the Sun, in words. */
function partOfDay(iso: string, lon: number): string {
  const h = (new Date(iso).getUTCHours() + lon / 15 + 48) % 24;
  return h < 6 ? 'before dawn' : h < 12 ? 'in the morning' : h < 18 ? 'in the afternoon' : 'in the evening';
}

export function notes(a: Answer, m: NotesMeta): string {
  const at = (iso: string): string => date(iso, { ...DAY, hour: '2-digit', minute: '2-digit' });
  const n = LIGHTS.length;
  const near = table('km')[0];
  const know = table('expected')[0];
  const atl = LIGHTS.filter((l) => l.basin === 'North Atlantic');
  const basins = [...new Set(LIGHTS.map((l) => l.basin))].map((b) => [b, LIGHTS.filter((l) => l.basin === b).length] as const).sort((x, y) => y[1] - x[1]);
  const pacific = basins.filter(([b]) => b.includes('Pacific')).reduce((s, [, k]) => s + k, 0);
  return `
    <h1 id="notes-title" tabindex="-1" autofocus>What is real here</h1>
    <p>The missing boat is a story. Its drift is not: it is the drift of a real NOAA buoy, number ${m.id}, in the ${m.basin}. We hid where it went, let the model work it out, spent the same fuel two ways, and then looked.</p>
    <p>This is a student project. It has never been tested on a real missing boat.</p>

    <h2>Real data in the film</h2>
    <ul>
      <li>The buoy's start and end: ${at(m.start)} to ${at(m.end)} UTC, ${m.fixes} positions published by NOAA.</li>
      <li>Where the clouds are: a NASA satellite picture of this sea from ${date(m.sky, DAY)}. It is a daytime picture and we show it as night. The height of the clouds, their fine shape and the light on them are ours. We opened the clouds over the drift, or some would have covered it.</li>
      <li>The Sun, Moon, Venus and stars stand where they stood over that place at the hour we play.</li>
      <li>The waves are ${m.sea.wave_height} m high because the wave model gives that for this place at ${at(m.sea.time)} UTC.</li>
    </ul>
    <h2>Model</h2>
    <ul>
      <li>The glow is 100,000 runs of the drift model, computed in your browser from ocean current data for those 24 hours, with random errors sized on 55 other buoys. When the page asks where you would look, and again when the real position shows, it turns into small lights: each one is one run, drawn where that run ends. Where they stand closer together, more runs end. Nothing else shapes it. The number at the top counts the lights in the picture. The other runs lie outside it, under cloud, or in water that has been searched.</li>
      <li>This is a test on a day that was already past. It was not a prediction made in advance.</li>
    </ul>
    <h2>Calculated</h2>
    <ul>
      <li>Both searches are calculated. No boat went out. Each has ${TANK_KM} km of fuel, starts at the last seen point and sees 2 km to each side. The app pays for its travel from the same tank. Water that has been looked at goes dark, and the lights of the runs that end there go out. At "It was here" the orange light is the real place of the buoy, and the white one is the app's boat where its search ended.</li>
      <li>${reach('The app', a.app)} ${reach('A search around the last seen point', a.aroundLastSeen)}</li>
      <li>The test assumes the target holds still while you search: ${TANK_KM} km is 8 hours at 15 km/h. A real one would not. Everything within 2 km counts as seen, and no fuel is kept for the way home. The search tool does keep it.</li>
    </ul>
    <h2>Drawn</h2>
    <ul>
      <li>The sea, both boats and the lamp. The buoy you see on the water is drawn from the general shape of such buoys. The photograph shows two real ones of that kind, not this one (${link('https://www.climate.gov/news-features/climate-tech/doing-their-part-drifter-buoys-provide-ground-truth-climate-data', 'NOAA Climate.gov')}, courtesy NOAA Atlantic Oceanographic and Meteorological Laboratory).</li>
      <li>The hour. The buoy's 24 hours ended at ${date(m.end, { hour: '2-digit', minute: '2-digit' })} UTC, ${partOfDay(m.end, m.lon)} at that place. We play the missing boat's day ${m.shiftH} hour${m.shiftH > 1 ? 's' : ''} later than the data and both searches on the morning after it, so that the Sun comes up while you watch.</li>
      <li>The skies at sea level are photographs of other places, turned so that the Sun stands at its real bearing. The wind was ${m.sea.wind_speed_ms.toFixed(1)} m/s. How many whitecaps we drew does not follow from that; the height of the waves does follow the data.</li>
      <li>${a.app.found ? 'This buoy was chosen to tell the story. The model does not always do this well: <a href="#/atlantic">see a day it failed</a>.' : `This buoy was chosen because the model failed on it. ${a.missKm >= Math.max(...LIGHTS.map((l) => l.miss)) - 0.1 ? `Of the ${n} it is the worst miss.` : ''}`}</li>
    </ul>

    <h2>The ${n} buoys</h2>
    <ul>
      <li>All are real, and each light stands at the true distance and direction that buoy drifted. They come from different seas and days and are drawn from one start. ${pacific} of the ${n} were in the Pacific.</li>
      <li>None of them was used to tune the model. That was done on 55 other buoys from other months. Your browser works out both searches again each time.</li>
      <li>A search where it was last seen finds ${found(0).length}, none farther than ${Math.ceil(farthest(found(0)))} km. The app finds ${found(1).length}. It never finds the other ${n - found(1).length}.</li>
      <li><b>Where we lose:</b> of the ${near.all} buoys that drifted less than 10 km, the simple search finds ${near.found[0]} and the app ${near.found[1]}. You cannot know that before you search. Where the model expected less than 10 km, it is ${know.found[0]} against ${know.found[1]} of ${know.all}.</li>
      <li>In the North Atlantic the app helps little: it finds ${found(1, atl).length} of ${atl.length}, the simple search ${found(0, atl).length}.</li>
    </ul>

    <h2>Predictions made in advance</h2>
    <ul>
      <li>Only the ${link(REPO, 'sealed rounds')} are that. Each was written down, fingerprinted and time-stamped before the buoys' positions existed. The page reads them live and shows what is open, won and lost. If they cannot be loaded, it shows a stored copy and says so. They use real forecasts and may do worse than the ${n}, which used data from after the fact.</li>
    </ul>

    <h2>The search tool</h2>
    <ul>
      <li>It opens on one of three practice searches that never happened, on real ocean data stored on ${date(example.sea.fetched, DAY)}. Their day stays the same whenever you open the page. Tap another place, and the page asks for the data of that place, still for the same day.</li>
      <li>Never tested on a real boat. For everything but a buoy it adds wind, at rates measured at sea by others (${link('https://arxiv.org/abs/1111.1102', 'Breivik and Allen, 2008')}). The current data already holds some of the drift from waves, so a little may be counted twice.</li>
      <li>Steering by compass: the water carries the search boat and the target alike. In our simulation on the ${compass.buoys} buoys, with a boat of ${compass.speedKmh} km/h, a pattern steered by compass finds ${compass.compass} and the same pattern on fixed GPS points ${compass.gps}. A boat that catches much wind drifts away from the pattern.</li>
      <li>"In so many of 100 runs" is the model's own estimate. On the ${compass.buoys} buoys such estimates added up to ${Math.round(compass.expected)} finds. In truth it was ${compass.still}.</li>
      <li>After a search that found nothing we assume that you would have seen it ${SEES * 10} times in 10 where you passed. The glow that stays on the map at the end is counted with that. It is a guess, and searches after the first are not tested. ${LIMIT.testedH} hours of drift is what we tested; the tool stops at ${LIMIT.driftH}.</li>
      <li>The coast is simplified and there are no depths. It is not a chart. The Urdu is our own translation.</li>
    </ul>

    <h2>Others do this too</h2>
    <p>Rescue services have had such tools for a long time: ${link('https://www.dcms.uscg.mil/Our-Organization/Assistant-Commandant-for-Acquisitions-CG-9/International-Acquisition/SAROPS/', 'SAROPS')} of the US Coast Guard, the open ${link('https://opendrift.github.io/', 'OpenDrift')}, and ${link('https://sarati.incois.gov.in/about', 'SARAT')} of INCOIS in India, which gives fishermen a search area in their own languages. We add a plan for one boat and one tank, a card to steer by, and a public record of predictions, right and wrong.</p>

    <h2>Data</h2>
    <p>Buoys: NOAA OSMC. Currents, waves and wind: ${link('https://open-meteo.com/', 'Open-Meteo')} (${link('https://creativecommons.org/licenses/by/4.0/', 'CC BY 4.0')}), currents from the MeteoFrance SMOC model. Coast: ${link('https://www.naturalearthdata.com/', 'Natural Earth')} (public domain). Magnetic north: NOAA's World Magnetic Model. Stars: ${link('https://codeberg.org/astronexus/hyg', 'HYG database')} by David Nash (${link('https://creativecommons.org/licenses/by-sa/4.0/', 'CC BY-SA 4.0')}). Skies: ${link('https://polyhaven.com/', 'Poly Haven')} (CC0). We acknowledge the use of imagery provided by services from NASA's Global Imagery Browse Services (GIBS), part of NASA's Earth Science Data and Information System (ESDIS).</p>
    <button type="button">Close</button>`;
}
