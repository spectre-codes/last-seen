// Positions the way boats write them: degrees and decimal minutes.
const two = (v: number, n: number): string => v.toFixed(1).padStart(n, '0');
export function show(lat: number, lon: number): string {
  const one = (v: number, pos: string, neg: string): string => {
    let d = Math.floor(Math.abs(v));
    let m = Math.round((Math.abs(v) - d) * 600) / 10;
    if (m >= 60) { d++; m = 0; }
    return `${d}° ${two(m, 4)}′ ${v < 0 ? neg : pos}`;
  };
  return `${one(lat, 'N', 'S')}, ${one(lon, 'E', 'W')}`;
}

/** Reads "23.9, 66.2", "23° 54.0' N 66° 12.0' E", "4 6 5 S, 58 37 39 E" and the like. */
export function read(text: string): [number, number] | null {
  const t = text.trim().toUpperCase().replace(/[°º'′"″:]/g, ' ').replace(/−/g, '-');
  const part = (s: string): number => {
    const n = s.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
    if (!n.length || n.length > 3 || n.slice(1).some((v) => v < 0 || v >= 60)) return NaN;
    const v = Math.abs(n[0]) + (n[1] ?? 0) / 60 + (n[2] ?? 0) / 3600;
    return /^\s*-/.test(s) || /[SW]/.test(s) ? -v : v;
  };
  const m = t.match(/^([^A-Z]*[NS])[\s,;]*([^A-Z]*[EW])$/) ?? t.match(/^([^,;]+)[,;]([^,;]+)$/) ?? t.match(/^(-?[\d.]+)\s+(-?[\d.]+)$/);
  if (!m || /[^\d\s.,;NSEW-]/.test(t)) return null;
  const [lat, lon] = [part(m[1]), part(m[2])];
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? [lat, lon] : null;
}
