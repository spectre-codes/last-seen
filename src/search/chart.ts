// The map for choosing a place: the coast, drawn in the colours of the film. Drag, wheel, two fingers, or the two buttons.
import type { Ring } from './land.ts';

export class Chart {
  private at = { lon: 62, lat: 18, px: 9 }; // middle of the picture and pixels per degree
  private readonly c: CanvasRenderingContext2D;
  private readonly down = new Map<number, { x: number; y: number }>();
  private moved = 0;
  private due = 0;
  /** Share of the width on the left that the words cover. */
  left = 0.42;
  marks: { lat: number; lon: number; name: string }[] = [];
  onPick: (lat: number, lon: number) => void = () => {};

  constructor(private readonly el: HTMLCanvasElement, private readonly land: readonly Ring[]) {
    this.c = el.getContext('2d')!;
    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId);
      this.down.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.down.size === 1) this.moved = 0; else this.moved = 99;
    });
    el.addEventListener('pointermove', (e) => {
      const p = this.down.get(e.pointerId);
      if (!p) return;
      const others = [...this.down].filter(([k]) => k !== e.pointerId).map(([, v]) => v);
      if (others.length) {
        const o = others[0];
        const [a, b] = [Math.hypot(p.x - o.x, p.y - o.y), Math.hypot(e.clientX - o.x, e.clientY - o.y)];
        this.zoom(b / Math.max(a, 1), (e.clientX + o.x) / 2, (e.clientY + o.y) / 2);
      } else {
        this.moved += Math.hypot(e.clientX - p.x, e.clientY - p.y);
        if (this.moved > 5) { this.at.lon -= (e.clientX - p.x) / this.at.px; this.at.lat += (e.clientY - p.y) / this.at.px; }
      }
      [p.x, p.y] = [e.clientX, e.clientY];
      this.draw();
    });
    const up = (e: PointerEvent): void => {
      const one = this.down.size === 1 && this.down.has(e.pointerId);
      this.down.delete(e.pointerId);
      if (e.type === 'pointerup' && one && this.moved <= 5) { const [lat, lon] = this.where(e.clientX, e.clientY); if (Math.abs(lat) <= 90) this.onPick(lat, lon); }
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom(Math.exp(-e.deltaY * 0.0016), e.clientX, e.clientY); }, { passive: false });
    addEventListener('resize', () => this.draw());
  }

  private mid(): [number, number] { return innerWidth < 701 ? [innerWidth / 2, innerHeight * 0.2] : [innerWidth * (0.5 + this.left / 2), innerHeight / 2]; }
  private where(x: number, y: number): [number, number] {
    const [cx, cy] = this.mid();
    return [this.at.lat - (y - cy) / this.at.px, ((((this.at.lon + (x - cx) / this.at.px + 180) % 360) + 360) % 360) - 180];
  }
  screen(lat: number, lon: number): [number, number] {
    const [cx, cy] = this.mid();
    const d = ((((lon - this.at.lon + 180) % 360) + 360) % 360) - 180;
    return [cx + d * this.at.px, cy - (lat - this.at.lat) * this.at.px];
  }
  zoom(f: number, x = this.mid()[0], y = this.mid()[1]): void {
    const [lat, lon] = this.where(x, y);
    this.at.px = Math.min(1400, Math.max(innerWidth / 360, this.at.px * f));
    const [cx, cy] = this.mid();
    [this.at.lon, this.at.lat] = [lon - (x - cx) / this.at.px, lat + (y - cy) / this.at.px];
    this.draw();
  }
  /** Shows two places together. */
  frame(a: readonly [number, number], b: readonly [number, number]): void {
    const span = Math.max(Math.abs(a[0] - b[0]) * 2.2, Math.abs(a[1] - b[1]) * 1.6, 2.2);
    this.at = { lat: (a[0] + b[0]) / 2, lon: (a[1] + b[1]) / 2, px: Math.min(innerWidth * (innerWidth < 701 ? 0.9 : 1 - this.left), innerHeight * (innerWidth < 701 ? 0.36 : 0.9)) / span };
    this.draw();
  }

  show(on: boolean): void { this.el.hidden = !on; if (on) this.draw(); }

  draw(): void {
    if (this.due || this.el.hidden) return;
    this.due = requestAnimationFrame(() => { this.due = 0; this.paint(); });
  }
  private paint(): void {
    const { c, el, at } = this;
    const k = Math.min(devicePixelRatio || 1, 2);
    const [w, h] = [innerWidth, innerHeight];
    at.lat = Math.min(85, Math.max(-85, at.lat));
    if (el.width !== Math.round(w * k) || el.height !== Math.round(h * k)) { el.width = Math.round(w * k); el.height = Math.round(h * k); }
    c.setTransform(k, 0, 0, k, 0, 0);
    c.fillStyle = '#0d1c28';
    c.fillRect(0, 0, w, h);
    const [cx, cy] = this.mid();
    const [west, east, south, north] = [at.lon - cx / at.px, at.lon + (w - cx) / at.px, at.lat - (h - cy) / at.px, at.lat + cy / at.px];
    const skip = Math.max(1, Math.floor(3.2 / at.px)); // far out, not every point is needed
    c.beginPath();
    for (const { pts, box } of this.land) {
      if (box[3] < south || box[1] > north) continue;
      for (let s = -720; s <= 720; s += 360) {
        if (box[2] + s < west || box[0] + s > east) continue;
        for (let i = 0; i < pts.length; i += pts.length > 40 * skip ? skip : 1) {
          const [x, y] = [cx + (pts[i][0] + s - at.lon) * at.px, cy - (pts[i][1] - at.lat) * at.px];
          if (i) c.lineTo(x, y); else c.moveTo(x, y);
        }
        c.closePath();
      }
    }
    c.fillStyle = '#04080c';
    c.fill();
    c.strokeStyle = 'rgb(150 190 205 / 0.34)';
    c.lineWidth = 1;
    c.stroke();
    if (w >= 701) {
      const g = c.createLinearGradient(0, 0, w * (this.left + 0.12), 0);
      g.addColorStop(0, 'rgb(3 8 13 / 0.86)'); g.addColorStop(0.72, 'rgb(3 8 13 / 0.74)'); g.addColorStop(1, 'rgb(3 8 13 / 0)');
      c.fillStyle = g;
      c.fillRect(0, 0, w * (this.left + 0.12), h);
    }
    c.font = `560 ${w < 701 ? 14 : 16}px "Archivo Variable", sans-serif`;
    for (const m of this.marks) {
      const [x, y] = this.screen(m.lat, m.lon);
      c.fillStyle = '#eaf4f6';
      c.beginPath(); c.arc(x, y, 4, 0, 7); c.fill();
      c.shadowColor = '#02060a'; c.shadowBlur = 6;
      c.fillText(m.name, x + 11, y + 5);
      c.shadowBlur = 0;
    }
  }
}
