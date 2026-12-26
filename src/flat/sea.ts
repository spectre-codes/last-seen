// The sea as a plain map, for a browser without WebGL: a 2D canvas, the same places, the same framing.
import type { Pt } from '../model/track.ts';
import type { Eye, Frame } from '../render/view.ts';

const COLD = '196 224 236';

const FOV = 28;
const RAD = Math.PI / 180;

export class FlatSea implements Eye {
  private readonly c: CanvasRenderingContext2D;
  private f: Frame = { at: [0, 0], wide: 100, turn: 0, down: 60, side: 0 };
  private w = 1;
  private h = 1;
  /** Focal length in CSS pixels, distance from the eye to the middle in km, and the tilt. */
  private lens = 1;
  private far = 1;
  private sin = 1;
  private cos = 0;
  private readonly tile = document.createElement('canvas');

  constructor(readonly el: HTMLCanvasElement) { this.c = el.getContext('2d')!; }
  get aspect(): number { return innerWidth / innerHeight; }

  /** Clears the picture and frames it exactly as the live camera would: same lens, same height, same tilt. */
  look(f: Frame): void {
    this.f = f;
    const k = Math.min(devicePixelRatio || 1, 2);
    [this.w, this.h] = [innerWidth, innerHeight];
    const [w, h] = [Math.round(this.w * k), Math.round(this.h * k)];
    if (this.el.width !== w || this.el.height !== h) [this.el.width, this.el.height] = [w, h];
    const a = this.aspect;
    const half = Math.tan((FOV / 2) * RAD);
    this.far = f.wide / (2 * half * Math.max(0.62, a));
    // An upright page sees wider, as in World.
    this.lens = this.h / 2 / (half * Math.min(1.9, Math.max(1, 1.15 / a)));
    [this.sin, this.cos] = [Math.sin(f.down * RAD), Math.cos(f.down * RAD)];
    const { c } = this;
    c.setTransform(k, 0, 0, k, 0, 0);
    c.globalAlpha = 1;
    c.fillStyle = '#0a1a25';
    c.fillRect(0, 0, this.w, this.h);
  }

  private at([x, y]: readonly [number, number]): Pt {
    const { f } = this;
    const [dx, dy, s, k] = [x - f.at[0], y - f.at[1], Math.sin(f.turn), Math.cos(f.turn)];
    const ahead = dx * s + dy * k;
    const z = this.lens / Math.max(0.05 * this.far, this.far + ahead * this.cos);
    return [this.w / 2 + (dx * k - dy * s + f.side * f.wide) * z, this.h / 2 - ahead * this.sin * z];
  }
  toScreen(xKm: number, yKm: number): { x: number; y: number } | null {
    const [x, y] = this.at([xKm, yKm]);
    return x < -0.025 * this.w || y < -0.025 * this.h || x > 1.025 * this.w || y > 1.025 * this.h ? null : { x, y };
  }
  /** The place (km) under a point of the page, in CSS pixels. */
  pick(x: number, y: number): Pt {
    const { f } = this;
    const up = (this.h / 2 - y) / this.lens;
    const ahead = (up * this.far) / (this.sin - up * this.cos);
    const right = ((x - this.w / 2) / this.lens) * (this.far + ahead * this.cos) - f.side * f.wide;
    const [s, k] = [Math.sin(f.turn), Math.cos(f.turn)];
    return [f.at[0] + right * k + ahead * s, f.at[1] - right * s + ahead * k];
  }

  /** The count of the runs as light: `count` holds n x n cells, 1 in the fullest, `half` km from the middle to each side. */
  glow(count: Float32Array, n: number, o: { x: number; y: number; half: number }, strength = 1): void {
    const { tile: t, c } = this;
    const step = Math.max(3, Math.round(this.w / 420));
    const [w, h] = [Math.ceil(this.w / step), Math.ceil(this.h / step)];
    if (t.width !== w || t.height !== h) [t.width, t.height] = [w, h];
    const d = t.getContext('2d')!;
    const im = d.createImageData(w, h);
    for (let j = 0, i = 0; j < h; j++) for (let k = 0; k < w; k++, i += 4) {
      const [x, y] = this.pick((k + 0.5) * step, (j + 0.5) * step);
      const [gx, gy] = [((x - o.x) / o.half * 0.5 + 0.5) * n - 0.5, ((y - o.y) / o.half * 0.5 + 0.5) * n - 0.5];
      if (gx < 0 || gy < 0 || gx >= n - 1 || gy >= n - 1) continue;
      const [ix, iy] = [Math.floor(gx), Math.floor(gy)];
      const [fx, fy, m] = [gx - ix, gy - iy, iy * n + ix];
      const v = (count[m] * (1 - fx) + count[m + 1] * fx) * (1 - fy) + (count[m + n] * (1 - fx) + count[m + n + 1] * fx) * fy;
      im.data[i] = 96; im.data[i + 1] = 190; im.data[i + 2] = 196; im.data[i + 3] = 190 * v ** 1.4 * strength;
    }
    d.putImageData(im, 0, 0);
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = 'high';
    c.drawImage(t, 0, 0, w * step, h * step);
  }

  /** `words`: boxes on the page that the pale edge leaves free. */
  land(rings: readonly Pt[][], words: readonly (readonly [number, number, number, number])[] = []): void {
    const { c } = this;
    const edge = new Path2D();
    for (const r of rings) { r.forEach((p, i) => { const [x, y] = this.at(p); if (i) edge.lineTo(x, y); else edge.moveTo(x, y); }); edge.closePath(); }
    c.fillStyle = '#04080c';
    c.fill(edge);
    c.strokeStyle = 'rgb(150 190 205 / 0.3)';
    c.lineWidth = 1;
    this.clearOf(words, () => c.stroke(edge));
  }

  /** Draws, but nothing within 3 px of these boxes on the page (left, top, right, bottom). */
  clearOf(boxes: readonly (readonly [number, number, number, number])[], draw: () => void): void {
    const { c } = this;
    c.save();
    for (const [l, t, r, b] of boxes) { c.beginPath(); c.rect(0, 0, this.w, this.h); c.rect(l - 3, t - 3, r - l + 6, b - t + 6); c.clip('evenodd'); }
    draw();
    c.restore();
  }

  /** The first `share` of a way. */
  line(pts: readonly Pt[], share: number, alpha: number, width = 2): void {
    if (pts.length < 2 || share <= 0) return;
    let left = share * pts.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);
    const { c } = this;
    c.beginPath();
    c.moveTo(...this.at(pts[0]));
    for (let i = 1; i < pts.length && left > 0; i++) {
      const [a, b] = [pts[i - 1], pts[i]];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const f = l > 0 ? Math.min(1, left / l) : 1;
      c.lineTo(...this.at([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]));
      left -= l;
    }
    c.lineWidth = width;
    c.lineJoin = c.lineCap = 'round';
    c.strokeStyle = `rgb(${COLD} / ${alpha})`;
    c.stroke();
  }

  /** One speck of moving water, with a tail where it came from. */
  streak(from: readonly [number, number], to: readonly [number, number], alpha: number): void {
    if (alpha <= 0.02) return;
    const { c } = this;
    const [a, b] = [this.at(from), this.at(to)];
    const g = c.createLinearGradient(...a, ...b);
    g.addColorStop(0, `rgb(${COLD} / 0)`);
    g.addColorStop(1, `rgb(${COLD} / ${alpha})`);
    c.strokeStyle = g;
    c.lineWidth = 1.5;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(...a);
    c.lineTo(...b);
    c.stroke();
  }

  /** A small cold light. */
  cold(p: readonly [number, number], alpha: number, r = 2.2): void {
    if (alpha <= 0.01) return;
    const { c } = this;
    c.beginPath();
    c.arc(...this.at(p), r, 0, 7);
    c.fillStyle = `rgb(${COLD} / ${Math.min(1, alpha)})`;
    c.fill();
  }
  /** The one warm light: a real position that was found or shown. */
  warm(p: readonly [number, number], s: number, r = 15): void {
    if (s <= 0.02) return;
    const { c } = this;
    const [x, y] = this.at(p);
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    const k = Math.min(1, s);
    g.addColorStop(0, `rgb(255 238 205 / ${k})`);
    g.addColorStop(0.14, `rgb(255 196 112 / ${0.95 * k})`);
    g.addColorStop(0.4, `rgb(255 150 60 / ${0.26 * k})`);
    g.addColorStop(1, 'rgb(255 140 50 / 0)');
    c.fillStyle = g;
    c.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
}
