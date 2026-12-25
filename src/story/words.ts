// The three places where the page writes over the picture: one sentence, one large number, one tag. And the row of buttons.
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
export type Act = readonly [label: string, run: () => void];

class Words {
  private sayShown = '';
  private numShown = '';
  private tagShown = '';
  private actsShown = '';
  private swap = 0;
  private actSwap = 0;

  /** `quick`: come at once, with the picture. */
  say(text: string, small = false, quick = false): void {
    if (text === this.sayShown) return;
    this.sayShown = text;
    const e = $('say');
    e.classList.add('off');
    clearTimeout(this.swap);
    this.swap = window.setTimeout(() => {
      e.innerHTML = text;
      e.classList.toggle('small', small);
      if (text) e.classList.remove('off');
    }, e.innerHTML && !quick ? 240 : 30); // one frame at least, so the first words fade in too
  }

  /** One large number at a time, always in the same place. */
  number(big: string, under = ''): void {
    const key = `${big}|${under}`;
    if (key === this.numShown) return;
    this.numShown = key;
    const e = $('num');
    e.classList.toggle('off', !big);
    if (!big) return;
    e.children[0].textContent = big;
    e.children[1].textContent = under;
  }

  /** What in this picture is real, what is the model, what is story. */
  tag(html: string): void {
    if (html === this.tagShown) return;
    this.tagShown = html;
    $('tag').innerHTML = html;
  }

  /** The buttons called `name`; the first is the main one. They leave the way the words do: they fade, then are taken away. */
  acts(name: string, make: () => readonly Act[]): void {
    if (name === this.actsShown) return;
    this.actsShown = name;
    const row = $('acts');
    clearTimeout(this.actSwap);
    row.classList.add('off');
    row.inert = true;
    this.actSwap = window.setTimeout(() => {
      const set = make().map(([label, run], i) => {
        const e = document.createElement('button');
        e.type = 'button';
        e.textContent = label;
        if (i === 0) e.className = 'main';
        e.addEventListener('click', run);
        return e;
      });
      row.replaceChildren(...set);
      row.inert = false;
      // An empty row stays hidden, so the next buttons can fade in.
      if (set.length) this.actSwap = window.setTimeout(() => row.classList.remove('off'), 50);
    }, row.childElementCount ? 300 : 0);
  }
}
export const words = new Words();
