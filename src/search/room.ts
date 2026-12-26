// Finds room for a label: close to the thing it names, and clear of the lines and the other words.

/** Left, top, right, bottom, in pixels. */
export type Box = readonly [number, number, number, number];
interface Spot { x: number; y: number }

const over = (a: Box, b: Box): boolean => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

/** Whether the line from p to q touches the box. */
export function crosses(p: Spot, q: Spot, [l, t, r, b]: Box): boolean {
  let [from, to] = [0, 1];
  for (const [at, by, low, high] of [[p.x, q.x - p.x, l, r], [p.y, q.y - p.y, t, b]]) {
    if (Math.abs(by) < 1e-9) { if (at < low || at > high) return false; continue; }
    const [u, v] = [(low - at) / by, (high - at) / by];
    from = Math.max(from, Math.min(u, v));
    to = Math.min(to, Math.max(u, v));
  }
  return from <= to;
}

/** The top left corner for a label of this size beside `spot`. Without a free place it takes the one with the least in its way. */
export function beside(spot: Spot, [w, h]: readonly [number, number], [width, height]: readonly [number, number], words: readonly Box[], lines: readonly (readonly Spot[])[]): [number, number] {
  let [best, least]: [[number, number], number] = [[8, 8], Infinity];
  for (const far of [0, 12, 26, 44, 66, 92, 122, 160]) {
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * 2 * Math.PI;
      const [dx, dy] = [Math.cos(a), Math.sin(a)];
      // From the spot outwards, until the label's edge is `far` away. The first ring lies on the glow itself.
      const out = far ? far + Math.min(w / 2 / Math.max(Math.abs(dx), 1e-6), h / 2 / Math.max(Math.abs(dy), 1e-6)) : 0;
      const [x, y] = [spot.x + dx * out - w / 2, spot.y + dy * out - h / 2];
      if (x < 8 || y < 8 || x + w > width - 8 || y + h > height - 8) continue;
      const box: Box = [x - 6, y - 4, x + w + 6, y + h + 4];
      const bad = 100 * words.filter((b) => over(box, b)).length + lines.reduce((n, l) => n + l.filter((p, k) => k > 0 && crosses(l[k - 1], p, box)).length, 0);
      if (bad < least) [best, least] = [[x, y], bad];
      if (!bad) return best;
      if (!far) break;
    }
  }
  return best;
}
