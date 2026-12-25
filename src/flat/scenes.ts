// The proof, the sealed rounds and the search tool drawn as plain maps. What happens in them is the same code as on the
// live sea: the tales. Only the brush differs.
import type { Frame } from '../render/view.ts';
import { LIGHTS } from '../proof/field.ts';
import { ProofTale } from '../proof/tale.ts';
import { N, ToolTale, type Scene } from '../search/tale.ts';
import { RoundsTale } from '../sealed/tale.ts';
import type { Pt } from '../model/track.ts';
import type { FlatSea } from './sea.ts';

function lights(sea: FlatSea, at: readonly Pt[], lit: Float32Array, seen: Float32Array): void {
  at.forEach((p, i) => sea.cold(p, seen[i] * 0.34, seen[i] > 3 ? 3.2 : 2));
  const r = sea.aspect < 1 ? 7 : 15;
  at.forEach((p, i) => sea.warm(p, lit[i], r));
}

export class FlatProof extends ProofTale<FlatSea> {
  private readonly spots = LIGHTS.map((l) => l.at);
  show(): void {}
  protected paint(f: Frame): void { this.world.look(f); lights(this.world, this.spots, this.lit, this.seen); }
}

export class FlatRounds extends RoundsTale<FlatSea> {
  protected paint(f: Frame): void { this.world.look(f); lights(this.world, this.spots, this.lit, this.seen); }
}

export class FlatTool extends ToolTale<FlatSea> {
  show(): void {}
  protected paint(s: Scene): void {
    const { world: w, ways, count, counted } = this;
    w.look(s.frame);
    w.glow(count, N, counted, s.glow);
    w.land(this.coast);
    w.line(ways.home, s.home, 0.3, 2);
    w.line(ways.out, s.out, 0.55, 2);
    w.line(ways.pattern, s.pattern, 0.95, 2.2);
    w.cold([0, 0], 0.8);
    if (s.boatOn) w.cold(s.boat, 1, 3.4);
  }
}
