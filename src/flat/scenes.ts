// The proof, the sealed rounds and the search tool drawn as plain maps. What happens in them is the same code as on the
// live sea: the tales. Only the brush differs.
import type { Frame } from '../render/view.ts';
import { LIGHTS } from '../proof/field.ts';
import { ProofTale } from '../proof/tale.ts';
import { N } from '../search/count.ts';
import { ToolTale, type Scene } from '../search/tale.ts';
import { RoundsTale } from '../sealed/tale.ts';
import { BeatTale, type Picture } from '../beat/tale.ts';
import { ring } from '../beat/ring.ts';
import { SIGHT_KM, TANK_KM, type Pt } from '../model/track.ts';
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
    w.land(this.coast, this.words);
    w.clearOf(this.words, () => {
      w.line(ways.home, s.home, 0.3, 2);
      w.line(ways.out, s.out, 0.55, 2);
      w.line(ways.pattern, s.pattern, 0.95, 2.2);
    });
    for (const p of this.dots) w.cold(p, 1, 3.6);
    if (s.boatOn) w.cold(s.boat, 1, 3.4);
  }
}

export class FlatBeat extends BeatTale<FlatSea> {
  show(): void {}
  protected paint(p: Picture): void {
    const { world: w, round: r, you, plan } = this;
    w.look(p.frame);
    if (p.drift > 0) w.line(this.path, p.drift, 0.9, 2.2);
    if (p.glow > 0) w.glow(this.count, N, this.counted, 0.8 * p.glow);
    for (const s of this.specks) w.streak(s.from, s.at, 0.62 * p.water * s.on);
    // The water each boat has looked at, 2 km to each side of it, and its way.
    const wide = (2 * SIGHT_KM * innerWidth) / p.frame.wide / (w.aspect < 1 ? 1.1 : 1);
    [(you ?? plan)?.track, you && r!.app.track].forEach((track, i) => {
      if (!track) return;
      const share = Math.min(1, p.km[i] / TANK_KM);
      w.line(track, share, i ? 0.20 : 0.26, wide);
      w.line(track, share, i ? 0.5 : 0.8, i ? 1.6 : 2);
    });
    if (you) { w.line(ring(r!.truth), p.truth, 0.7, 1.3); w.warm(r!.truth, 1.4 * p.truth, 17); }
    w.cold([0, 0], 1, 4.6);
    if (p.aim) w.cold(p.aim, 1, 4.6);
  }
}
