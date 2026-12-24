// Port of the geometry helpers in reference/evaluate_last_seen.py.
// x is km east, y is km north of an origin (usually the last seen point).

const RAD = Math.PI / 180;
const KM_PER_DEG_LON = 111.3195;
const KM_PER_DEG_LAT = 111.1329;

/** Python's modulo: the result takes the sign of the divisor. */
const pmod = (a: number, n: number): number => ((a % n) + n) % n;

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const r = 6371.0088;
  const dp = (lat2 - lat1) * RAD;
  const dl = (pmod(lon2 - lon1 + 180, 360) - 180) * RAD;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dl / 2) ** 2;
  return 2 * r * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function latlonToXyKm(lat: number, lon: number, lat0: number, lon0: number): [number, number] {
  const dlon = pmod(lon - lon0 + 180, 360) - 180;
  return [dlon * KM_PER_DEG_LON * Math.cos(lat0 * RAD), (lat - lat0) * KM_PER_DEG_LAT];
}

export function xyKmToLatlon(x: number, y: number, lat0: number, lon0: number): [number, number] {
  const cosLat = Math.max(Math.cos(lat0 * RAD), 0.1);
  return [lat0 + y / KM_PER_DEG_LAT, pmod(lon0 + x / (KM_PER_DEG_LON * cosLat) + 180, 360) - 180];
}
