// The game on the live sea. What happens in it, and when, is in tale.ts.
import * as THREE from 'three';
import type { Pt } from '../model/track.ts';
import { Lights } from '../render/lights.ts';
import { Track } from '../render/marks.ts';
import { toView } from '../render/view.ts';
import type { World } from '../render/world.ts';
import { N } from '../search/count.ts';
import { ring } from './ring.ts';
import { BeatTale, type Picture } from './tale.ts';

const COLD = new THREE.Vector3(0.62, 0.84, 1.0);
/** Points in the tail of one speck. */
const TAIL = 15;

export class Beat extends BeatTale<World> {
  private readonly tracks: Track[];
  private readonly sight: Track;
  private readonly water: Lights;
  /** Your centre, the last seen point, the app's point, the real buoy, and where the visitor points. */
  private readonly marks: Lights;
  private readonly field: THREE.DataTexture;
  private readonly none = new THREE.DataTexture(new Uint8Array(4), 1, 1);

  constructor(world: World) {
    super(world);
    const line = (alpha: number): Track => { const t = new Track(world.origin, world.res, COLD); t.u.uAlpha.value = alpha; world.marks.add(t.mesh); return t; };
    this.tracks = [line(0.95), line(0.5), line(0.5)];
    this.sight = line(0.7);
    this.water = new Lights(world.origin, world.res, Array.from({ length: this.specks.length * TAIL }, () => [0, 0] as const));
    this.marks = new Lights(world.origin, world.res, Array.from({ length: 5 }, () => [0, 0] as const));
    world.marks.add(this.water.mesh, this.marks.mesh);
    this.field = new THREE.DataTexture(new Uint16Array(N * N), N, N, THREE.RedFormat, THREE.HalfFloatType);
    this.field.minFilter = this.field.magFilter = THREE.LinearFilter;
    this.none.needsUpdate = true;
    this.show(false);
  }
  show(on: boolean): void { for (const m of [...this.tracks, this.sight, this.water, this.marks]) m.mesh.visible = on; }

  protected override judged(): void {
    [this.you!, this.round!.seen, this.round!.app].forEach((s, i) => this.tracks[i].set(s.track));
    this.sight.set(ring(this.round!.truth));
    const d = this.field.image.data as unknown as Uint16Array;
    for (let i = 0; i < d.length; i++) d[i] = THREE.DataUtils.toHalfFloat(this.count[i]);
    this.field.needsUpdate = true;
  }

  protected paint(p: Picture): void {
    const { world: w, round: r, you } = this;
    const px = w.renderHeight / 1080;
    this.tracks.forEach((t, i) => { t.u.uTo.value = you ? t.length * p.share[i] : 0; t.u.uWidth.value = Math.max(1.3, (i ? 1.9 : 3) * px); });
    this.sight.u.uTo.value = you ? this.sight.length * p.truth : 0;
    this.sight.u.uWidth.value = Math.max(1, 1.5 * px);
    const at = this.water.mesh.geometry.getAttribute('at');
    this.specks.forEach((s, i) => {
      for (let k = 0; k < TAIL; k++) {
        const f = k / TAIL;
        at.setXY(i * TAIL + k, s.at[0] + (s.from[0] - s.at[0]) * f, s.at[1] + (s.from[1] - s.at[1]) * f);
        this.water.seen[i * TAIL + k] = (w.aspect < 1 ? 1.1 : 2.1) * p.water * s.on * (1 - f) ** 1.5;
      }
    });
    at.needsUpdate = true;
    // A phone shows the same sea on a tenth of the picture: smaller and fainter specks, or they run into the names.
    this.water.u.uSize.value = w.aspect < 1 ? 0.3 : 0.42;
    this.water.push();
    const where = this.marks.mesh.geometry.getAttribute('at');
    ([you?.centre, [0, 0], r?.app.centre, r?.truth, p.aim] as (Pt | null | undefined)[]).forEach((q, i) => { if (q) where.setXY(i, ...q); });
    where.needsUpdate = true;
    this.marks.seen.set([you ? 6 : 0, 7, 6 * p.share[2], 0, p.aim ? 7 : 0]);
    this.marks.lit.set([0, 0, 0, 1.4 * p.truth, 0]);
    this.marks.u.uSize.value = w.aspect < 1 ? 2.6 : 1.5;
    this.marks.push();
    const view = toView(p.frame, w.aspect);
    const { x, y, half } = this.counted;
    w.above.u.uDrift.value = this.field;
    (w.above.u.uDriftAt.value as THREE.Vector4).set(x, y, 1 / (2 * half), 1);
    w.above.u.uSearched.value = this.none;
    const none = { x: 0, y: 0, gain: 0, size: 1 };
    w.fade = 1;
    w.render({
      low: view, high: view, mix: 1, points: [none, none],
      light: { glow: 0.95 * p.glow, lamp: [0, 0], lampI: 0, boat: [0, 0], boatI: 0, own: 0.4, pool: p.frame.at, cut: [0, 0], dawn: 0, sunrise: 0, gap: [0, 0, 0, 0], gapSize: [6000, 9000] },
    }, this.time);
  }
}
