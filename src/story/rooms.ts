// The parts of the app, each under its own address, and the way from one to another.
import { stageAt, type Stage } from './stages.ts';

const ROOMS = [['', 'The film'], ['proof', 'All 173 buoys'], ['beat', 'Beat the app'], ['sealed', 'Predictions made in advance'], ['search', 'Plan a search']] as const;
/** The links at the foot of each panel. */
export const roomLinks = (here: string): string => `<nav class="rooms" aria-label="Other parts">${ROOMS.filter(([k]) => k !== here).map(([k, name]) => `<a href="#${k && `/${k}`}">${name}</a>`).join('')}</nav>`;

export interface Room {
  /** What the picture is, for a screen reader. */
  name: string;
  enter(): void;
  leave(): void;
  step(dt: number, draw: boolean): void;
  /** After a picture was drawn: words and sound. */
  after(): void;
  skip(): void;
  tap?(e: PointerEvent): void;
  /** The pointer moves over the picture without being pressed; null when it leaves. */
  over?(e: PointerEvent | null): void;
  arrow?(x: number, y: number): void;
  /** The Enter key, when no button has it. */
  press?(): void;
}

/** Shows the room of the address, and changes it through a moment of black. */
export class Rooms {
  now: Room;
  private address = location.hash;
  private cutting = 0;

  /** `stage`: the story that is loaded. Another one is another sea, so it starts the page again under its address. */
  constructor(private readonly film: Room, private readonly others: Record<string, Room>, private readonly canvas: HTMLElement, stage: Stage) {
    this.now = film;
    addEventListener('hashchange', () => {
      if (location.hash === this.address) return;
      this.address = location.hash;
      const black = document.querySelector('#cut')!;
      black.classList.add('on');
      clearTimeout(this.cutting);
      const next = stageAt(this.address);
      this.cutting = window.setTimeout(() => {
        if (next && next !== stage) { location.reload(); return; }
        this.enter(this.asked());
        this.cutting = window.setTimeout(() => black.classList.remove('on'), 60);
      }, 340);
    });
    this.enter(this.asked());
  }

  private asked(): Room { return this.others[location.hash.match(/^#\/(\w+)/)?.[1] ?? ''] ?? this.film; }
  private enter(to: Room): void {
    this.now.leave();
    document.querySelector('#corner')!.classList.remove('off');
    document.querySelector<HTMLElement>('#checked')!.hidden = true;
    this.now = to;
    this.canvas.setAttribute('aria-label', to.name);
    to.enter();
  }

  /** Arrow keys go to the room, unless a form or a dialog wants them. */
  keys(woken: () => void): void {
    addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]') || (e.target as HTMLElement).closest?.('form')) return;
      if (e.key === 'Enter' && this.now.press && !(e.target as HTMLElement).closest?.('button, a')) { e.preventDefault(); woken(); this.now.press(); return; }
      const step: Record<string, [number, number]> = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
      if (!step[e.key]) return;
      e.preventDefault();
      woken();
      this.now.arrow?.(...step[e.key]);
    });
  }
}
