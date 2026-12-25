// Keeps the picture smooth. One ladder, from the full picture down to the lightest: first coarser clouds, then fewer
// steps through them, then fewer pixels, then a simpler sea. The glow and the lamp are never touched.
import { QUALITY, type World } from '../render/world.ts';

type Tier = keyof typeof QUALITY;
interface Rung { tier: Tier; scale: number; clouds: number; steps: number }

const rung = (tier: Tier, scale: number, clouds: number, steps: number): Rung => ({ tier, scale, clouds, steps });
export const LADDER: readonly Rung[] = [
  rung('high', 1, 0.6, 150), rung('high', 1, 0.45, 150), rung('high', 1, 0.35, 100), rung('high', 0.88, 0.35, 90), rung('high', 0.77, 0.35, 90),
  rung('mid', 0.86, 0.35, 80), rung('mid', 0.74, 0.32, 70), rung('low', 0.74, 0.32, 60), rung('low', 0.60, 0.30, 50), rung('low', 0.48, 0.30, 45),
];

export class Governor {
  /** Which rung of the ladder we stand on. 0 is the full picture. */
  at: number;
  readonly frames: number[] = [];
  private readonly least: number;
  private readonly fixed: boolean;
  private sum = 0;
  private n = 0;
  private calm = 0;
  private tries = 0;

  /** `tier`: the page asked for one fixed tier (?quality=low). Then only the resolution still adapts below it. */
  constructor(private readonly world: World, tier: Tier | null) {
    this.fixed = tier !== null;
    this.at = this.least = tier === null ? 0 : LADDER.findIndex((l) => l.tier === tier);
    this.go(this.at);
  }

  get tier(): Tier { return LADDER[this.at].tier; }

  /** Milliseconds for one trial frame that draws near and far together. A weak graphics card starts on a lower rung. */
  start(ms: number): void {
    if (this.fixed) return;
    const jump = ms > 220 ? 8 : ms > 120 ? 5 : ms > 70 ? 2 : 0;
    this.go(Math.max(this.at, jump));
  }

  frame(ms: number): void {
    if (ms > 250) return; // the tab was hidden
    this.frames.push(ms);
    this.sum += ms;
    this.n++;
    if (this.sum < 700) return;
    const mean = this.sum / this.n;
    this.sum = this.n = 0;
    if (mean > 18.6) {
      this.calm = 0;
      this.go(this.at + (mean > 34 ? 3 : mean > 25 ? 2 : 1));
    } else if (mean < 17.2 && this.at > this.least && this.tries < 3 && ++this.calm > 7) {
      this.calm = 0;
      this.tries++;
      this.go(this.at - 1);
    }
  }

  private go(at: number): void {
    this.at = Math.min(LADDER.length - 1, at);
    const { tier, scale, clouds, steps } = LADDER[this.at];
    this.world.setQuality({ ...QUALITY[tier], scale, clouds, steps });
  }
}
