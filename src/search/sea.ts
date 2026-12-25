// Ocean and wind data for one place, straight from Open-Meteo to the visitor's browser. No key, no server of ours.
import { prepareCase, type DriftInput, type PreparedCase, type StencilSeries, type StencilTag } from '../model/drift.ts';
import { interpTime } from '../model/drift.ts';

const STENCIL_DEG = 0.35; // as in the test on the 173 buoys
const HOUR = 3_600_000;

export interface SeaData {
  /** When it was fetched, ISO. */
  fetched: string;
  lat: number; lon: number;
  hours_utc: string[];
  marine_stencil: Record<string, StencilSeries>;
  /** Stencil points without data: land is near. */
  nulls: string[];
  wind: { speed_ms: number[]; dir_deg: number[] };
  waves: { height_m: (number | null)[]; dir_deg: (number | null)[]; period_s: (number | null)[] };
}
/** The data ready for the model: time 0 is the moment last seen. */
export interface Sea {
  data: SeaData;
  prepared: PreparedCase;
  /** Wind velocity in m/s, towards east and north, each hour of the data. */
  windU: Float64Array; windV: Float64Array;
  /** Hour of the data at which it was last seen, and how many hours of data follow. */
  t0: number; hours: number;
}
export class NoSea extends Error {}

const wrap = (lon: number): number => ((((lon + 180) % 360) + 360) % 360) - 180;
const stamp = (ms: number): string => new Date(ms).toISOString().slice(0, 13) + ':00';

interface Reply { hourly?: Record<string, (number | null)[]> & { time: string[] } }
async function ask(url: string, params: Record<string, string>): Promise<Reply[]> {
  const r = await fetch(`${url}?${new URLSearchParams(params)}`, { signal: AbortSignal.timeout(20_000) });
  if (r.status === 429) throw new NoSea('The data service has had too many questions. Try again in a minute.');
  const body = await r.json().catch(() => null) as { reason?: string } | Reply | Reply[] | null;
  if (!r.ok || !body) throw new NoSea(`The data service did not answer${body && 'reason' in body && body.reason ? `: ${body.reason}` : '.'}`);
  return Array.isArray(body) ? body : [body as Reply];
}

/** The place itself and the four points 39 km round it at which the model reads the current. */
export function stencil(lat: number, lon: number): { tag: StencilTag; lat: number; lon: number }[] {
  const cos = Math.max(Math.cos((lat * Math.PI) / 180), 0.25);
  return ([['C', 0, 0], ['N', STENCIL_DEG, 0], ['S', -STENCIL_DEG, 0], ['E', 0, STENCIL_DEG], ['W', 0, -STENCIL_DEG]] as const)
    .map(([tag, dy, dx]) => ({ tag, lat: lat + dy, lon: wrap(lon + dx / cos) }));
}

/** Hourly currents at the place and 39 km round it, wind and waves, from `from` to `to` (ms). */
export async function fetchSea(lat: number, lon: number, from: number, to: number): Promise<SeaData> {
  const places = stencil(lat, lon).map((p) => ({ tag: p.tag, lat: +p.lat.toFixed(4), lon: +p.lon.toFixed(4) }));
  const span = { start_hour: stamp(from), end_hour: stamp(Math.ceil(to / HOUR) * HOUR), timezone: 'UTC' };
  let marine: Reply[];
  let wave: Reply[];
  let wind: Reply[];
  try {
    [marine, wave, wind] = await Promise.all([
      ask('https://marine-api.open-meteo.com/v1/marine', { latitude: places.map((p) => p.lat).join(), longitude: places.map((p) => p.lon).join(), hourly: 'ocean_current_velocity,ocean_current_direction', ...span }),
      ask('https://marine-api.open-meteo.com/v1/marine', { latitude: String(places[0].lat), longitude: String(places[0].lon), hourly: 'wave_height,wave_direction,wave_period', ...span }),
      ask('https://api.open-meteo.com/v1/forecast', { latitude: String(places[0].lat), longitude: String(places[0].lon), hourly: 'wind_speed_10m,wind_direction_10m', wind_speed_unit: 'ms', ...span }),
    ]);
  } catch (e) {
    if (e instanceof NoSea) throw e;
    throw new NoSea('The ocean data could not be loaded. Check the connection and try again.');
  }
  const time = marine[0].hourly?.time ?? [];
  const full = (v?: (number | null)[]): v is number[] => !!v && v.length === time.length && v.length > 1 && v.every((x) => x !== null);
  const marine_stencil: Record<string, StencilSeries> = {};
  const nulls: string[] = [];
  places.forEach((p, i) => {
    const h = marine[i]?.hourly;
    const [vel, dir] = [h?.ocean_current_velocity, h?.ocean_current_direction];
    if (full(vel) && full(dir)) marine_stencil[p.tag] = { lat: p.lat, lon: p.lon, vel_kmh: vel, dir_deg: dir };
    else nulls.push(p.tag);
  });
  if (!marine_stencil.C) throw new NoSea('There is no ocean current data for this place and time. It is on land, too close to the coast, or outside the days the service covers. The app cannot help here.');
  const w = wind[0].hourly;
  if (!w || !full(w.wind_speed_10m) || !full(w.wind_direction_10m)) throw new NoSea('There is no wind data for this place and time.');
  const v = wave[0].hourly;
  return {
    fetched: new Date().toISOString(), lat, lon, hours_utc: time, marine_stencil, nulls,
    wind: { speed_ms: w.wind_speed_10m, dir_deg: w.wind_direction_10m },
    waves: { height_m: v?.wave_height ?? [], dir_deg: v?.wave_direction ?? [], period_s: v?.wave_period ?? [] },
  };
}

export function prepareSea(data: SeaData, seen: number): Sea {
  const first = Date.parse(data.hours_utc[0] + ':00Z');
  const last = first + (data.hours_utc.length - 1) * HOUR;
  const input: DriftInput = { lat0: data.lat, lon0: data.lon, t_start: new Date(seen).toISOString(), t_end: new Date(last).toISOString(), hours_utc: data.hours_utc, marine_stencil: data.marine_stencil };
  const rad = Math.PI / 180;
  return {
    data, prepared: prepareCase(input), t0: (seen - first) / HOUR, hours: (last - seen) / HOUR,
    // Wind direction is where it comes FROM.
    windU: Float64Array.from(data.wind.speed_ms, (s, i) => -s * Math.sin(data.wind.dir_deg[i] * rad)),
    windV: Float64Array.from(data.wind.speed_ms, (s, i) => -s * Math.cos(data.wind.dir_deg[i] * rad)),
  };
}
export const windAt = (s: Sea, h: number): [number, number] => [interpTime(s.windU, s.t0 + h), interpTime(s.windV, s.t0 + h)];
