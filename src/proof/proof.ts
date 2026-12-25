// The proof on the live sea. What happens in it, and when, is in tale.ts.
import { Lights } from '../render/lights.ts';
import { toView, type Frame } from '../render/view.ts';
import type { World } from '../render/world.ts';
import { lerp, smooth } from '../story/curves.ts';
import { LIGHTS } from './field.ts';
import { ProofTale } from './tale.ts';

export class Proof extends ProofTale<World> {
  readonly lights: Lights;

  constructor(world: World) {
    super(world);
    this.lights = new Lights(world.origin, world.res, LIGHTS.map((l) => l.at), this.lit, this.seen);
    world.marks.add(this.lights.mesh);
  }
  show(on: boolean): void { this.lights.mesh.visible = on; }

  protected paint(f: Frame): void {
    const w = this.world;
    const cam = toView(f, w.aspect);
    this.lights.push();
    this.lights.u.uSize.value = lerp(1.0, 0.82, smooth(60, 200, cam.alt / 1000));
    w.fade = 1;
    const none = { x: 0, y: 0, gain: 0, size: 1 };
    w.render({
      low: cam, high: cam, mix: 1, points: [none, none],
      // Dark water, no clouds: the buoys come from every ocean, so no real sky belongs over this picture.
      light: { glow: 0, lamp: [0, 0], lampI: 0, boat: [0, 0], boatI: 0, own: 0.62, pool: [0, 0], cut: [0, 0], dawn: 0, sunrise: 0, gap: [0, 0, 0, 0], gapSize: [600, 900] },
    }, this.time);
  }
}
