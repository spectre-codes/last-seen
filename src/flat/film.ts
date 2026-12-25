// The film without WebGL: the poster and the question, then the recorded film, then the result, worked out here from the
// same data as in the live version.
import { checked } from '../proof/field.ts';
import type { Answer } from '../story/answer.ts';
import { words, type Act } from '../story/words.ts';
import { verdict, type VerdictMeta } from '../story/verdict.ts';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
/** Seconds into the recording at which the first button was pressed. */
export const PRESSED_S = 9.3;

export class FlatFilm {
  state: 'ask' | 'play' | 'end' = 'ask';
  private readonly video = document.createElement('video');
  private failed = false;

  constructor(private readonly answer: Answer, private readonly meta: VerdictMeta, private readonly recorded: boolean, private readonly more: () => readonly Act[], private readonly retry: (() => void) | null) {
    const { video: v } = this;
    Object.assign(v, { id: 'film', muted: true, playsInline: true, preload: recorded ? 'metadata' : 'none', hidden: true });
    v.setAttribute('aria-label', 'The film, recorded from the live app');
    if (recorded) v.src = `${import.meta.env.BASE_URL}film.mp4`;
    v.addEventListener('ended', () => this.end());
    v.addEventListener('error', () => { this.failed = true; if (this.state === 'play') this.end(); });
    $('poster').after(v);
  }

  enter(): void { this.state = 'ask'; }
  leave(): void { this.video.pause(); this.video.hidden = true; $('checked').hidden = true; }

  private play(): void {
    if (!this.recorded || this.failed) { this.end(); return; }
    this.state = 'play';
    this.video.currentTime = PRESSED_S;
    this.video.hidden = false;
    this.video.play().catch(() => this.end());
  }
  skip(): void { this.end(); }
  private end(): void {
    this.state = 'end';
    this.video.pause();
    this.video.hidden = true;
  }

  update(): void {
    const { state: s } = this;
    $('title').classList.toggle('off', s !== 'ask');
    $('checked').hidden = s !== 'ask';
    $('checked').classList.remove('off');
    $('skip').hidden = s !== 'play';
    words.number('');
    words.tag(s === 'play' ? 'Recorded from the live app' : s === 'end' ? `<b>Real data:</b> NOAA buoy ${this.meta.id}, its place and drift` : '');
    words.say(s === 'ask' ? 'A boat is missing. One boat. One tank of diesel. Where would you look?' : s === 'end' ? verdict(this.answer, this.meta, null, false) : '');
    words.acts(s, () => s === 'ask' ? [['Search where it was last seen', () => this.play()]]
      : s === 'end' ? [...this.more().slice(0, -1), ...(this.recorded && !this.failed ? [['Watch the recorded film', () => this.play()] as Act] : []), ...(this.retry ? [['Try the live picture', this.retry] as Act] : []), ...this.more().slice(-1)] : []);
    $('checked').querySelector('a')!.textContent = checked();
  }
}
