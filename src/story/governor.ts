// Keeps the picture smooth: lowers resolution first, then detail, and carefully tries to climb back.
import { QUALITY, type World } from '../render/world.ts';

type Tier = keyof typeof QUALITY;
const ORDER: Tier[] = ['low', 'mid', 'high'];

export class Governor {
  tier: Tier;
  scale = 1;
  readonly frames: number[] = [];
  private sum = 0;
  private n = 0;
  private calm = 0;
  private tries = 0;

  constructor(private readonly world: World, tier: Tier | null) {
    this.tier = tier ?? 'high';
    this.locked = tier !== null;
    world.setQuality(QUALITY[this.tier]);
  }

  /** True when the page asked for one fixed tier (?quality=low). Resolution still adapts. */
  readonly locked: boolean;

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
      if (this.scale > 0.72) this.set(this.scale * (mean > 28 ? 0.76 : 0.88));
      else if (this.tier !== 'low' && !this.locked) {
        this.tier = ORDER[ORDER.indexOf(this.tier) - 1];
        this.world.setQuality(QUALITY[this.tier]);
        this.set(0.95);
      } else if (this.scale > 0.45) this.set(this.scale * 0.9);
    } else if (mean < 17.2 && this.scale < 1 && this.tries < 3 && ++this.calm > 7) {
      this.calm = 0;
      this.tries++;
      this.set(Math.min(1, this.scale * 1.08));
    }
  }

  private set(s: number): void {
    this.scale = s;
    this.world.setScale(s);
  }
}
