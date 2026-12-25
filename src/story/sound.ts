// All sound is made here from noise and pulses; there are no recordings. Silent until the first click.
import { clamp, smooth } from './curves.ts';
import type { Status } from './story.ts';

export class Sound {
  muted = false;
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private water!: GainNode;
  private lap!: GainNode;
  private lapTone!: BiquadFilterNode;
  private wind!: GainNode;
  private windTone!: BiquadFilterNode;
  private engine!: GainNode;
  private engineTone!: BiquadFilterNode;
  private high!: GainNode;
  private nextBeat = 0;
  private lastHour = 0;
  private rang = false;
  private lastPitch = 0;
  private readonly noise = makeNoise();

  /** Must be called from a click or key press. */
  start(): void {
    if (this.ctx) { void this.ctx.resume(); return; }
    const c = new AudioContext();
    this.ctx = c;
    const n = this.noise;
    this.master = c.createGain();
    this.master.gain.value = 0;
    const comp = c.createDynamicsCompressor();
    this.master.connect(comp).connect(c.destination);
    const bed = (type: BiquadFilterType, freq: number, q: number, rate: number): [GainNode, BiquadFilterNode] => {
      const s = c.createBufferSource();
      s.buffer = n;
      s.loop = true;
      s.loopEnd = 6.5;
      s.playbackRate.value = rate;
      const f = c.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = c.createGain();
      g.gain.value = 0;
      s.connect(f).connect(g).connect(this.master);
      s.start(0, Math.random() * 5);
      return [g, f];
    };
    [this.water] = bed('lowpass', 420, 0.3, 0.8);
    [this.lap, this.lapTone] = bed('bandpass', 900, 0.7, 1.1);
    [this.wind, this.windTone] = bed('bandpass', 500, 1.3, 0.6);
    this.engine = c.createGain();
    this.engine.gain.value = 0;
    this.engineTone = c.createBiquadFilter();
    this.engineTone.type = 'lowpass';
    this.engineTone.frequency.value = 900;
    this.engine.connect(this.engineTone).connect(this.master);
    // The held note under the reveal: three quiet sines, slightly apart.
    this.high = c.createGain();
    this.high.gain.value = 0;
    this.high.connect(this.master);
    for (const [f, a] of [[73.4, 0.5], [110.2, 0.34], [146.6, 0.2], [220.7, 0.07]] as const) {
      const o = c.createOscillator();
      o.frequency.value = f;
      const g = c.createGain();
      g.gain.value = a;
      o.connect(g).connect(this.high);
      o.start();
    }
    this.nextBeat = c.currentTime + 0.05;
    this.setMuted(this.muted);
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.12);
  }

  update(s: Status): void {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const now = c.currentTime;
    const near = 1 - smooth(Math.log(3), Math.log(900), Math.log(Math.max(s.alt, 1)));
    // Air thins with height, and the wind with it.
    const air = Math.exp(-s.alt / 9000);
    const set = (g: AudioParam, v: number, k = 0.15): void => { g.setTargetAtTime(v, now, k); };
    const slap = clamp(Math.abs(s.boatPitch - this.lastPitch) * 60);
    this.lastPitch = s.boatPitch;
    // When the engine dies the ear is still set for it: at first there is almost nothing, then the water.
    const hush = s.phase === 'dead' && s.engine === 0 ? 0.35 + 0.65 * smooth(1.2, 3.2, s.t) : 1;
    set(this.water.gain, (0.15 * near + 0.05 * air) * hush);
    set(this.lap.gain, (0.02 + 0.10 * slap) * near * hush, 0.08);
    set(this.lapTone.frequency, 600 + 900 * slap, 0.1);
    set(this.wind.gain, (0.07 + 0.32 * (1 - near) * air) * (0.75 + 0.25 * Math.sin(now * 0.7) * Math.sin(now * 0.23)), 0.4);
    set(this.windTone.frequency, 380 + 260 * (1 - near) + 90 * Math.sin(now * 0.31), 0.5);
    const running = (s.phase === 'opening' && s.t > 3) || s.phase === 'rise' || s.phase === 'plan' || s.phase === 'run' || (s.phase === 'dead' && s.engine > 0);
    const load = s.phase === 'run' || s.phase === 'plan' ? 1 : 0.35;
    set(this.engine.gain, running ? (0.16 + 0.5 * near) * (s.phase === 'dead' ? s.engine : 1) : 0, s.phase === 'dead' ? 0.02 : 0.2);
    // A one-cylinder diesel: one thump per firing.
    const gap = 1 / (s.phase === 'dead' ? 3.4 : 5.2 + 3.6 * load);
    while (this.nextBeat < now + 0.12) {
      if (this.nextBeat < now) this.nextBeat = now;
      if (running && !(s.phase === 'dead' && Math.random() < 0.45)) this.thump(this.nextBeat);
      this.nextBeat += gap * (1 + (Math.random() - 0.5) * (s.phase === 'dead' ? 0.6 : 0.05));
    }
    // One soft tick per hour of drift, rising a little as the day goes by.
    const h = Math.floor(s.beat?.hour ?? 0);
    if (s.phase === 'above' && h > this.lastHour && h <= 24) this.ping(180 + h * 9, 0.03, 0.5);
    this.lastHour = h;
    set(this.high.gain, s.phase === 'above' ? 0.05 * smooth(3, 12, s.t) : 0, 0.8);
    if (s.buoyLit && !this.rang) {
      this.ping(293.7, 0.20, 3.2);
      this.ping(440.5, 0.10, 3.6);
    }
    this.rang = s.buoyLit;
  }

  /** The scene with the 173 lights: wind far above the water, and none of it when the app's count is in. */
  room(t: number): void {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const now = c.currentTime;
    const set = (g: AudioParam, v: number, k: number): void => { g.setTargetAtTime(v, now, k); };
    const quiet = t > 25 && t < 27.4 ? 0 : 1;
    for (const g of [this.engine, this.lap]) set(g.gain, 0, 0.2);
    set(this.water.gain, 0.03 * quiet, 0.3);
    set(this.wind.gain, 0.10 * quiet * (0.8 + 0.2 * Math.sin(now * 0.5)), 0.3);
    set(this.high.gain, 0.03 * quiet, 0.3);
    this.nextBeat = now;
  }

  private thump(at: number): void {
    const c = this.ctx!;
    const o = c.createOscillator();
    const g = c.createGain();
    o.frequency.setValueAtTime(96, at);
    o.frequency.exponentialRampToValueAtTime(41, at + 0.07);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(0.75, at + 0.006);
    g.gain.exponentialRampToValueAtTime(0.001, at + 0.12);
    o.connect(g).connect(this.engine);
    o.start(at);
    o.stop(at + 0.14);
    const s = c.createBufferSource();
    s.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 760;
    f.Q.value = 0.9;
    const k = c.createGain();
    k.gain.setValueAtTime(0.5, at);
    k.gain.exponentialRampToValueAtTime(0.001, at + 0.06);
    s.connect(f).connect(k).connect(this.engine);
    s.start(at, Math.random() * 6, 0.08);
  }

  private ping(freq: number, vol: number, len: number): void {
    const c = this.ctx!;
    const t = c.currentTime;
    const o = c.createOscillator();
    const g = c.createGain();
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + len + 0.05);
  }
}

/** Seven seconds of soft noise. Made while the page loads: made at the first click, it would hold up the picture. */
function makeNoise(): AudioBuffer {
  const rate = 48_000;
  const n = new AudioBuffer({ numberOfChannels: 2, length: rate * 7, sampleRate: rate });
  for (let ch = 0; ch < 2; ch++) {
    const d = n.getChannelData(ch);
    let b = 0;
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1;
      b = 0.985 * b + 0.12 * w;
      d[i] = b * 0.75 + w * 0.08;
    }
    // Fade the loop into itself.
    const f = rate / 2;
    for (let i = 0; i < f; i++) d[i] = d[i] * (i / f) + d[d.length - f + i] * (1 - i / f);
  }
  return n;
}
