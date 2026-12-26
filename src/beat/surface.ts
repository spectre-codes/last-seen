// What the game draws on the water itself. The sea's own shader turns it into foam and smooth water, so it moves, shines and
// breaks up with the waves. Red: foam, green: water you looked at, blue: water the app looked at.
import * as THREE from 'three';
import { SIGHT_KM, type Pt } from '../model/track.ts';
import { along, type Way } from './way.ts';

const SIZE = 1024;
/** Smooth water beside a boat's way: share of the 2 km that can be seen from it, and how smooth. It fades out, so it has no edge. */
const CALM = [[1, 36], [0.84, 72], [0.68, 112], [0.52, 156], [0.36, 200], [0.2, 240]] as const;

export class Surface {
  readonly texture: THREE.CanvasTexture;
  /** Km from side to side, and the middle. */
  span = 100;
  private at: Pt = [0, 0];
  private readonly c = Surface.sheet();
  private readonly sheet = Surface.sheet();
  private static sheet(): CanvasRenderingContext2D {
    const el = document.createElement('canvas');
    el.width = el.height = SIZE;
    const c = el.getContext('2d', { willReadFrequently: true })!; // kept in memory: it is handed to the graphics card as a whole
    c.lineCap = c.lineJoin = 'round';
    return c;
  }
  constructor() {
    this.texture = new THREE.CanvasTexture(this.c.canvas);
    this.texture.colorSpace = THREE.NoColorSpace;
    this.texture.flipY = false;
    this.texture.generateMipmaps = true;
    this.texture.minFilter = THREE.LinearMipmapLinearFilter;
    this.texture.anisotropy = 8;
  }
  private xy([x, y]: Pt): Pt { const k = SIZE / this.span; return [SIZE / 2 + (x - this.at[0]) * k, SIZE / 2 - (y - this.at[1]) * k]; }
  private px(km: number, least = 1.1): number { return Math.max(least, (km * SIZE) / this.span); }
  private line(pts: readonly Pt[]): void { const { c } = this; c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(...this.xy(p)) : c.moveTo(...this.xy(p)))); }

  begin(at: Pt, span: number): void {
    const { c } = this;
    [this.at, this.span] = [at, span];
    c.globalCompositeOperation = 'source-over';
    c.fillStyle = '#000';
    c.fillRect(0, 0, SIZE, SIZE);
    c.globalCompositeOperation = 'lighter';
  }
  /** Threads of foam, `km` wide at the head and thin at the tail. */
  threads(all: readonly { pts: readonly Pt[]; on: number }[], strength: number, km: number): void {
    const { c } = this;
    c.lineCap = 'butt'; // half the work of round ends, and foam hides the difference
    for (const { pts, on } of all) {
      const n = pts.length - 1;
      for (let i = 0; i < n; i++) {
        const f = 1 - i / n;
        c.strokeStyle = `rgb(${Math.round(255 * strength * on * f)} 0 0)`;
        c.lineWidth = this.px(km * (0.4 + 0.6 * f));
        c.beginPath();
        c.moveTo(...this.xy(pts[i]));
        c.lineTo(...this.xy(pts[i + 1]));
        c.stroke();
      }
    }
    c.lineCap = 'round';
  }
  /** The foam that something dragged by the water leaves behind it. */
  trail(way: Way, share: number, strength: number, km: number): void {
    const { c } = this;
    const { done } = along(way, share);
    for (const [w, v] of [[1.8, 0.35], [1, 0.65]] as const) { c.strokeStyle = `rgb(${Math.round(255 * strength * v)} 0 0)`; c.lineWidth = this.px(km * w); this.line(done); c.stroke(); }
  }
  /** Broken water round a hull, so that the boat lies in the sea and not on it. */
  churn(at: Pt, km: number, strength: number): void {
    const { c } = this;
    const [x, y] = this.xy(at);
    const r = this.px(km, 3);
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgb(${Math.round(255 * strength)} 0 0)`);
    g.addColorStop(0.55, `rgb(${Math.round(150 * strength)} 0 0)`);
    g.addColorStop(1, 'rgb(0 0 0)');
    c.fillStyle = g;
    c.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  /**
   * A search from `from` to `to`, shares of its way: water smoothed by the boat, and the foam of its wake in the middle.
   * It is added to a sheet of its own that stays, so that each picture only draws the new piece.
   */
  searched(way: Way, from: number, to: number, channel: 'g' | 'b', km: number): void {
    if (to <= from) return;
    const c = this.sheet;
    const { done } = along(way, to);
    // A little of what is there already, so that no gap shows.
    let back = (to - from) * way.km + 0.5, i = done.length - 1;
    while (i > 0 && back > 0) { back -= Math.hypot(done[i][0] - done[i - 1][0], done[i][1] - done[i - 1][1]); i--; }
    c.beginPath();
    done.slice(i).forEach((p, k) => (k ? c.lineTo(...this.xy(p)) : c.moveTo(...this.xy(p))));
    for (const [w, v] of CALM) { c.strokeStyle = channel === 'g' ? `rgb(0 ${v} 0)` : `rgb(0 0 ${v})`; c.lineWidth = this.px(2 * SIGHT_KM * w); c.stroke(); }
    const wake = Math.min(km, 1.3);
    for (const [w, r] of [[1.15, 95], [0.46, 230]] as const) {
      c.strokeStyle = `rgb(${r} 0 0)`;
      c.lineWidth = this.px(wake * w);
      c.stroke();
    }
  }
  /** Empties that sheet, and lays it on the water. */
  clear(): void { const c = this.sheet; c.globalCompositeOperation = 'source-over'; c.fillStyle = '#000'; c.fillRect(0, 0, SIZE, SIZE); c.globalCompositeOperation = 'lighten'; }
  lay(): void { this.c.drawImage(this.sheet.canvas, 0, 0); }
  end(): void { this.texture.needsUpdate = true; }
}
