// The search tool on the live sea. What happens in it, and when, is in tale.ts.
import * as THREE from 'three';
import { Coast } from '../render/coast.ts';
import { Lights } from '../render/lights.ts';
import { Clear, Track } from '../render/marks.ts';
import { toView } from '../render/view.ts';
import type { World } from '../render/world.ts';
import { N } from './count.ts';
import { RADIUS, ToolTale, type Scene } from './tale.ts';

const COLD = new THREE.Vector3(0.62, 0.84, 1.0);

export class Tool extends ToolTale<World> {
  private readonly out: Track;
  private readonly pattern: Track;
  private readonly home: Track;
  private readonly clear = new Clear();
  private readonly points: Lights;
  private readonly shore: Coast;
  private readonly field: THREE.DataTexture;
  private readonly none = new THREE.DataTexture(new Uint8Array(4), 1, 1);

  constructor(world: World, land: ArrayBuffer) {
    super(world, land);
    const line = (alpha: number): Track => { const t = new Track(world.origin, world.res, COLD, 12, this.clear); world.marks.add(t.mesh); t.u.uAlpha.value = alpha; return t; };
    [this.out, this.pattern, this.home] = [line(0.55), line(0.9), line(0.28)];
    this.shore = new Coast(world.origin, world.res, this.clear, Clear.glsl);
    this.points = new Lights(world.origin, world.res, [[0, 0], [0, 0]]);
    world.marks.add(this.shore.mesh, this.points.mesh);
    this.field = new THREE.DataTexture(new Uint16Array(N * N), N, N, THREE.RedFormat, THREE.HalfFloatType);
    this.field.minFilter = this.field.magFilter = THREE.LinearFilter;
    this.none.needsUpdate = true;
    this.show(false);
  }
  show(on: boolean): void { for (const m of [this.out.mesh, this.pattern.mesh, this.home.mesh, this.shore.mesh, this.points.mesh]) m.visible = on; }

  protected override planned(): void {
    this.out.set(this.ways.out);
    this.pattern.set(this.ways.pattern);
    this.home.set(this.ways.home);
    this.shore.set(this.coast, RADIUS);
  }
  protected override recounted(): void {
    const d = this.field.image.data as unknown as Uint16Array;
    for (let i = 0; i < d.length; i++) d[i] = THREE.DataUtils.toHalfFloat(this.count[i]);
    this.field.needsUpdate = true;
  }

  protected paint(s: Scene): void {
    const w = this.world;
    for (const [t, f] of [[this.out, s.out], [this.pattern, s.pattern], [this.home, s.home]] as const) { t.u.uTo.value = t.length * f; t.u.uWidth.value = Math.max(1.4, (2.4 * w.renderHeight) / 1080); }
    this.clear.set(this.words);
    const { dots } = this;
    const at = this.points.mesh.geometry.getAttribute('at');
    dots.forEach((p, i) => at.setXY(i, ...p));
    at.needsUpdate = true;
    this.points.seen.set([9, dots.length > 1 ? 9 : 0]);
    this.points.u.uSize.value = w.aspect < 1 ? 2.4 : 1.25;
    this.points.push();
    const view = toView(s.frame, w.aspect);
    const { x, y, half } = this.counted;
    w.above.u.uDrift.value = this.field;
    (w.above.u.uDriftAt.value as THREE.Vector4).set(x, y, 1 / (2 * half), 1);
    w.above.u.uSearched.value = this.none;
    w.look(view);
    const q = w.place(...s.boat).project(w.camera);
    w.fade = 1;
    w.render({
      low: view, high: view, mix: 1, points: [{ x: 0, y: 0, gain: 0, size: 1 }, { x: q.x * 0.5 + 0.5, y: q.y * 0.5 + 0.5, gain: s.boatOn ? 1 : 0, size: 1 }],
      light: { glow: 1.25 * s.glow, lamp: [0, 0], lampI: 0, boat: [0, 0], boatI: 0, own: 0.4, pool: s.frame.at, cut: [0, 0], dawn: 0, sunrise: 0, gap: [0, 0, 0, 0], gapSize: [6000, 9000] },
    }, this.time);
  }
}
