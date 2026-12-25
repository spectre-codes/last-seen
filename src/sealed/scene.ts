// The sealed buoys on the live sea. What happens in it, and when, is in tale.ts.
import { Lights } from '../render/lights.ts';
import { toView, type Frame } from '../render/view.ts';
import type { World } from '../render/world.ts';
import type { Sheet } from './data.ts';
import { RoundsTale } from './tale.ts';

export class Rounds extends RoundsTale<World> {
  lights: Lights | null = null;

  override set(sheet: Sheet): void {
    super.set(sheet);
    this.lights = new Lights(this.world.origin, this.world.res, this.spots, this.lit, this.seen);
    this.lights.mesh.visible = true;
    this.lights.u.uSize.value = 0.95;
    this.world.marks.add(this.lights.mesh);
  }
  override drop(): void {
    super.drop();
    if (this.lights) { this.world.marks.remove(this.lights.mesh); this.lights.mesh.geometry.dispose(); }
    this.lights = null;
  }

  protected paint(f: Frame): void {
    const { world: w, lights: l } = this;
    if (l) {
      const at = l.mesh.geometry.getAttribute('at');
      this.spots.forEach(([x, y], i) => at.setXY(i, x, y));
      at.needsUpdate = true;
      l.push();
    }
    const view = toView(f, w.aspect);
    const none = { x: 0, y: 0, gain: 0, size: 1 };
    w.fade = 1;
    w.render({
      low: view, high: view, mix: 1, points: [none, none],
      light: { glow: 0, lamp: [0, 0], lampI: 0, boat: [0, 0], boatI: 0, own: 0.62, pool: [0, 0], cut: [0, 0], dawn: 0, sunrise: 0, gap: [0, 0, 0, 0], gapSize: [6000, 9000] },
    }, this.time);
  }
}
