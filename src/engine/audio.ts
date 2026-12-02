/**
 * Synthesised ambience, so the site ships no audio files.
 * Everything is created lazily on the first user gesture.
 */
export class Ambience {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private brown!: AudioBuffer;
  muted = false;
  private timers: number[] = [];
  private note = 0;

  start(kind: 'shore' | 'wind' | 'night') {
    if (this.ctx) {
      this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    this.master.connect(ctx.destination);
    this.noise = this.makeNoise(false);
    this.brown = this.makeNoise(true);
    if (kind === 'shore') this.shore();
    if (kind === 'wind') this.wind(0.22);
    if (kind === 'night') {
      this.wind(0.06);
      this.crickets();
    }
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.ctx) {
      const t = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(t);
      this.master.gain.setTargetAtTime(m ? 0 : 0.8, t, 0.15);
    }
  }

  suspend() {
    this.ctx?.suspend();
  }
  resume() {
    this.ctx?.resume();
  }

  private makeNoise(brown: boolean) {
    const ctx = this.ctx!;
    const len = ctx.sampleRate * 3;
    const b = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      } else d[i] = w;
    }
    return b;
  }

  private loop(buf: AudioBuffer) {
    const s = this.ctx!.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    s.loopStart = Math.random();
    s.start(0, Math.random() * 2);
    return s;
  }

  private lfo(freq: number, depth: number, target: AudioParam) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.value = depth;
    o.connect(g).connect(target);
    o.start();
  }

  private shore() {
    const ctx = this.ctx!;
    // rolling surf: brown noise through a lowpass that breathes with the waves
    const src = this.loop(this.brown);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 520;
    const g = ctx.createGain();
    g.gain.value = 0.22;
    src.connect(lp).connect(g).connect(this.master);
    this.lfo(0.11, 0.14, g.gain);
    this.lfo(0.11, 260, lp.frequency);
    // hiss of foam
    const hiss = this.loop(this.noise);
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.value = 2400;
    hp.Q.value = 0.6;
    const hg = ctx.createGain();
    hg.gain.value = 0.018;
    hiss.connect(hp).connect(hg).connect(this.master);
    this.lfo(0.11, 0.014, hg.gain);
    this.wind(0.05);
  }

  private wind(level: number) {
    const ctx = this.ctx!;
    const src = this.loop(this.noise);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 420;
    bp.Q.value = 0.9;
    const g = ctx.createGain();
    g.gain.value = level * 0.5;
    src.connect(bp).connect(g).connect(this.master);
    this.lfo(0.07, 180, bp.frequency);
    this.lfo(0.043, level * 0.35, g.gain);
  }

  private crickets() {
    const ctx = this.ctx!;
    const voices = [
      { f: 4300, pan: -0.6 },
      { f: 4700, pan: 0.5 },
      { f: 3900, pan: 0.1 },
    ];
    voices.forEach((v, idx) => {
      const panner = ctx.createStereoPanner();
      panner.pan.value = v.pan;
      const vg = ctx.createGain();
      vg.gain.value = 0.012;
      panner.connect(vg).connect(this.master);
      const chirp = () => {
        if (!this.ctx) return;
        const t0 = ctx.currentTime + 0.05;
        for (let i = 0; i < 3; i++) {
          const o = ctx.createOscillator();
          o.frequency.value = v.f;
          const e = ctx.createGain();
          e.gain.value = 0;
          const t = t0 + i * 0.07;
          e.gain.setValueAtTime(0, t);
          e.gain.linearRampToValueAtTime(1, t + 0.012);
          e.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
          o.connect(e).connect(panner);
          o.start(t);
          o.stop(t + 0.06);
        }
        this.timers.push(window.setTimeout(chirp, 700 + Math.random() * 1500 + idx * 120));
      };
      this.timers.push(window.setTimeout(chirp, 400 + idx * 333));
    });
  }

  /** Soft bell for picking up a memory; climbs a pentatonic scale. */
  chime() {
    const ctx = this.ctx;
    if (!ctx) return;
    const scale = [0, 2, 4, 7, 9, 12, 14, 16];
    const semis = scale[this.note++ % scale.length];
    const f = 523.25 * Math.pow(2, semis / 12);
    const t = ctx.currentTime;
    [1, 2.01, 3.02].forEach((m, i) => {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f * m;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.16 / (i + 1), t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 1.6 - i * 0.3);
      o.connect(g).connect(this.master);
      o.start(t);
      o.stop(t + 1.7);
    });
  }

  /** Two-note owl call. */
  hoot() {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const call = (start: number, f0: number, f1: number, dur: number) => {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(f0, t + start);
      o.frequency.exponentialRampToValueAtTime(f1, t + start + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t + start);
      g.gain.linearRampToValueAtTime(0.22, t + start + 0.06);
      g.gain.setValueAtTime(0.22, t + start + dur * 0.6);
      g.gain.exponentialRampToValueAtTime(0.001, t + start + dur);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 900;
      o.connect(lp).connect(g).connect(this.master);
      o.start(t + start);
      o.stop(t + start + dur + 0.05);
    };
    call(0, 400, 360, 0.35);
    call(0.55, 420, 330, 0.7);
  }

  /** Faint airy sweep for a shooting star. */
  whoosh(level = 0.05) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 4;
    bp.frequency.setValueAtTime(3000, t);
    bp.frequency.exponentialRampToValueAtTime(900, t + 1.1);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + 0.15);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 1.2);
    s.connect(bp).connect(g).connect(this.master);
    s.start(t, Math.random() * 2);
    s.stop(t + 1.3);
  }

  /** Creak of a rope swing. */
  creak() {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(140, t);
    o.frequency.linearRampToValueAtTime(190, t + 0.25);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 900;
    bp.Q.value = 6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.025, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.3);
    o.connect(bp).connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.35);
  }

  dispose() {
    this.timers.forEach(clearTimeout);
    this.ctx?.close();
    this.ctx = null;
  }
}
